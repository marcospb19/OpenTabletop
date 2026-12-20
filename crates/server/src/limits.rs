use crate::settings::{PerAddress, Settings};
use axum::http::{HeaderMap, HeaderName};
use opentabletop_protocol::JoinError;
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// Where a request comes from. Everybody behind one router looks the same, so
/// limits have to leave room for a whole household.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct Address(IpAddr);

impl Address {
    /// What everybody shares once there are too many addresses to remember,
    /// and what a request with no address counts as.
    const OVERFLOW: Self = Self(IpAddr::V4(Ipv4Addr::UNSPECIFIED));

    pub(crate) fn new(ip: IpAddr) -> Self {
        match ip.to_canonical() {
            // One home gets at least a /64, so anything smaller would be easy
            // to get around.
            IpAddr::V6(ip) => {
                let network = u128::from(ip) & !u128::from(u64::MAX);
                Self(IpAddr::V6(Ipv6Addr::from(network)))
            }
            ip => Self(ip),
        }
    }
}

/// How many addresses to remember. Enough for everyone, and only a few MB.
const MOST_GUESTS: usize = 10_000;

/// How often addresses that have done nothing for a while are forgotten.
const FORGET_EVERY: Duration = Duration::from_secs(60);

const MEGABYTE: f64 = 1_000_000.0;

/// Counts what every address does, and what all of them download together.
pub(crate) struct Limits {
    per_address: PerAddress,
    header: Option<HeaderName>,
    max_connections: usize,
    inner: Mutex<Inner>,
}

struct Inner {
    guests: HashMap<Address, Guest>,
    connections: usize,
    traffic: Allowance,
    forgot_at: Instant,
}

struct Guest {
    connections: usize,
    rooms: Allowance,
    joins: Allowance,
    traffic: Allowance,
}

impl Guest {
    fn new(per: &PerAddress, now: Instant) -> Self {
        Guest {
            connections: 0,
            rooms: Allowance::per_minute(per.rooms_per_minute, now),
            joins: Allowance::per_minute(per.joins_per_minute, now),
            traffic: Allowance::megabytes(per.traffic, per.traffic_per_hour, now),
        }
    }

    /// Whether it's as if this address had never come.
    fn is_forgettable(&mut self, now: Instant) -> bool {
        self.connections == 0
            && self.rooms.is_full(now)
            && self.joins.is_full(now)
            && self.traffic.is_full(now)
    }
}

impl Limits {
    pub(crate) fn new(settings: &Settings) -> Arc<Self> {
        let now = Instant::now();
        Arc::new(Limits {
            per_address: settings.per_address.clone(),
            header: settings.client_address_header.clone(),
            max_connections: settings.max_connections,
            inner: Mutex::new(Inner {
                guests: HashMap::new(),
                connections: 0,
                traffic: Allowance::megabytes(settings.traffic, settings.traffic_per_hour, now),
                forgot_at: now,
            }),
        })
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Who's asking. The header only counts if the server was told to trust
    /// it, since anyone can send it.
    pub(crate) fn address_of(&self, headers: &HeaderMap, peer: Option<SocketAddr>) -> Address {
        let told = self.header.as_ref().and_then(|name| headers.get(name));
        let told = told.and_then(|value| value.to_str().ok()?.trim().parse().ok());
        told.or(peer.map(|peer| peer.ip()))
            .map_or(Address::OVERFLOW, Address::new)
    }

    pub(crate) fn open_room(&self, address: Address) -> Result<(), JoinError> {
        self.with_guest(address, |guest, traffic, now| {
            has_traffic(guest, traffic, now)?;
            guest
                .rooms
                .take(now)
                .then_some(())
                .ok_or(JoinError::TooFast)
        })
    }

    /// Joining a room, or looking into one.
    pub(crate) fn join(&self, address: Address) -> Result<(), JoinError> {
        self.with_guest(address, |guest, traffic, now| {
            has_traffic(guest, traffic, now)?;
            guest
                .joins
                .take(now)
                .then_some(())
                .ok_or(JoinError::TooFast)
        })
    }

    /// Whether a file may be sent to this address now.
    pub(crate) fn may_download(&self, address: Address) -> bool {
        self.with_guest(address, |guest, traffic, now| {
            has_traffic(guest, traffic, now).is_ok()
        })
    }

    /// Counts what was sent. Messages to someone at a table go out even once
    /// the traffic has run out, but new files, rooms and members wait.
    pub(crate) fn spend(&self, address: Address, bytes: usize) {
        // Bytes are far fewer than 2^53, so the conversion is exact.
        #[allow(clippy::cast_precision_loss)]
        let bytes = bytes as f64;
        self.with_guest(address, |guest, traffic, now| {
            guest.traffic.spend(bytes, now);
            traffic.spend(bytes, now);
        });
    }

    /// A WebSocket, counted until the returned guard is dropped.
    pub(crate) fn connect(self: &Arc<Self>, address: Address) -> Option<Connected> {
        let mut inner = self.lock();
        if inner.connections >= self.max_connections {
            return None;
        }
        let now = Instant::now();
        let Inner {
            guests,
            forgot_at,
            connections,
            ..
        } = &mut *inner;
        let (address, guest) = guest(guests, forgot_at, address, &self.per_address, now);
        if guest.connections >= self.per_address.connections {
            return None;
        }
        guest.connections += 1;
        *connections += 1;
        Some(Connected {
            limits: Arc::clone(self),
            address,
        })
    }

    fn with_guest<T>(
        &self,
        address: Address,
        then: impl FnOnce(&mut Guest, &mut Allowance, Instant) -> T,
    ) -> T {
        let mut inner = self.lock();
        let now = Instant::now();
        let Inner {
            guests,
            traffic,
            forgot_at,
            ..
        } = &mut *inner;
        let (_, guest) = guest(guests, forgot_at, address, &self.per_address, now);
        then(guest, traffic, now)
    }
}

/// Finds an address's counts, or starts them, forgetting idle ones now and
/// then. Past [`MOST_GUESTS`], new addresses all share one.
fn guest<'a>(
    guests: &'a mut HashMap<Address, Guest>,
    forgot_at: &mut Instant,
    address: Address,
    per: &PerAddress,
    now: Instant,
) -> (Address, &'a mut Guest) {
    if now.duration_since(*forgot_at) >= FORGET_EVERY {
        *forgot_at = now;
        guests.retain(|_, guest| !guest.is_forgettable(now));
    }
    let known = guests.contains_key(&address);
    let address = if known || guests.len() < MOST_GUESTS {
        address
    } else {
        Address::OVERFLOW
    };
    let guest = guests
        .entry(address)
        .or_insert_with(|| Guest::new(per, now));
    (address, guest)
}

fn has_traffic(guest: &mut Guest, traffic: &mut Allowance, now: Instant) -> Result<(), JoinError> {
    if !guest.traffic.has_some(now) {
        return Err(JoinError::TooFast);
    }
    if !traffic.has_some(now) {
        return Err(JoinError::ServerFull);
    }
    Ok(())
}

/// A WebSocket that counts against its address until it's dropped.
pub(crate) struct Connected {
    limits: Arc<Limits>,
    pub(crate) address: Address,
}

impl Drop for Connected {
    fn drop(&mut self) {
        let mut inner = self.limits.lock();
        inner.connections = inner.connections.saturating_sub(1);
        if let Some(guest) = inner.guests.get_mut(&self.address) {
            guest.connections = guest.connections.saturating_sub(1);
        }
    }
}

/// So much at once, coming back at a steady rate.
struct Allowance {
    left: f64,
    most: f64,
    per_second: f64,
    at: Instant,
}

impl Allowance {
    fn new(most: f64, per_second: f64, now: Instant) -> Self {
        Allowance {
            left: most,
            most,
            per_second,
            at: now,
        }
    }

    fn per_minute(count: u32, now: Instant) -> Self {
        Self::new(f64::from(count), f64::from(count) / 60.0, now)
    }

    fn megabytes(most: u32, per_hour: u32, now: Instant) -> Self {
        let most = f64::from(most) * MEGABYTE;
        Self::new(most, f64::from(per_hour) * MEGABYTE / 3600.0, now)
    }

    fn refill(&mut self, now: Instant) {
        let since = now.saturating_duration_since(self.at).as_secs_f64();
        self.left = (self.left + since * self.per_second).min(self.most);
        self.at = now;
    }

    fn take(&mut self, now: Instant) -> bool {
        self.refill(now);
        if self.left < 1.0 {
            return false;
        }
        self.left -= 1.0;
        true
    }

    fn has_some(&mut self, now: Instant) -> bool {
        self.refill(now);
        self.left > 0.0
    }

    /// Takes this much, even more than is left: then it's a while before
    /// there's some again.
    fn spend(&mut self, amount: f64, now: Instant) {
        self.refill(now);
        self.left -= amount;
    }

    fn is_full(&mut self, now: Instant) -> bool {
        self.refill(now);
        self.left >= self.most
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn limits(change: impl FnOnce(&mut Settings)) -> Arc<Limits> {
        let mut settings = Settings::default();
        change(&mut settings);
        Limits::new(&settings)
    }

    fn address(text: &str) -> Address {
        Address::new(text.parse().unwrap())
    }

    #[test]
    fn the_allowance_runs_out_and_comes_back() {
        let start = Instant::now();
        let mut rooms = Allowance::per_minute(2, start);
        assert!(rooms.take(start));
        assert!(rooms.take(start));
        assert!(!rooms.take(start));
        assert!(rooms.take(start + Duration::from_secs(30)));
        assert!(!rooms.take(start + Duration::from_secs(30)));
    }

    #[test]
    fn a_home_with_ipv6_is_one_address() {
        assert_eq!(address("2001:db8::1"), address("2001:db8::ffff:2"));
        assert_ne!(address("2001:db8::1"), address("2001:db8:0:1::1"));
        assert_eq!(address("::ffff:192.0.2.1"), address("192.0.2.1"));
    }

    #[test]
    fn the_header_only_counts_if_it_is_turned_on() {
        let mut headers = HeaderMap::new();
        headers.insert("fly-client-ip", "192.0.2.7".parse().unwrap());
        let peer = Some("10.0.0.1:5000".parse().unwrap());
        let off = limits(|_| {});
        assert_eq!(off.address_of(&headers, peer), address("10.0.0.1"));
        let on = limits(|s| s.client_address_header = Some("fly-client-ip".parse().unwrap()));
        assert_eq!(on.address_of(&headers, peer), address("192.0.2.7"));
        assert_eq!(on.address_of(&HeaderMap::new(), peer), address("10.0.0.1"));
        assert_eq!(on.address_of(&HeaderMap::new(), None), Address::OVERFLOW);
    }

    #[test]
    fn opening_rooms_too_fast_is_refused_for_that_address_only() {
        let limits = limits(|s| s.per_address.rooms_per_minute = 2);
        let (one, two) = (address("192.0.2.1"), address("192.0.2.2"));
        assert_eq!(limits.open_room(one), Ok(()));
        assert_eq!(limits.open_room(one), Ok(()));
        assert_eq!(limits.open_room(one), Err(JoinError::TooFast));
        assert_eq!(limits.open_room(two), Ok(()));
    }

    #[test]
    fn connections_count_until_they_close() {
        let limits = limits(|s| {
            s.max_connections = 3;
            s.per_address.connections = 2;
        });
        let (one, two) = (address("192.0.2.1"), address("192.0.2.2"));
        let first = limits.connect(one).unwrap();
        let _second = limits.connect(one).unwrap();
        assert!(limits.connect(one).is_none());
        drop(first);
        let _third = limits.connect(one).unwrap();
        let _fourth = limits.connect(two).unwrap();
        // Everyone's together is full now.
        assert!(limits.connect(address("192.0.2.3")).is_none());
    }

    #[test]
    fn traffic_runs_out_for_an_address_and_then_for_everyone() {
        let limits = limits(|s| {
            s.per_address.traffic = 2;
            s.traffic = 3;
        });
        let (one, two) = (address("192.0.2.1"), address("192.0.2.2"));
        limits.spend(one, 2_100_000);
        assert!(!limits.may_download(one));
        assert_eq!(limits.join(one), Err(JoinError::TooFast));
        assert!(limits.may_download(two));
        limits.spend(two, 1_000_000);
        assert!(!limits.may_download(address("192.0.2.3")));
        assert_eq!(
            limits.open_room(address("192.0.2.3")),
            Err(JoinError::ServerFull)
        );
    }

    #[test]
    fn made_up_addresses_do_not_fill_the_memory() {
        let limits = limits(|_| {});
        for n in 0..(MOST_GUESTS as u32 + 500) {
            let ip = IpAddr::V4(Ipv4Addr::from(0x0a00_0000 + n));
            let _ = limits.join(Address::new(ip));
        }
        assert!(limits.lock().guests.len() <= MOST_GUESTS + 1);
    }
}
