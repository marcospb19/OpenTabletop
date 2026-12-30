//! The table: every object, where it is, and the commands rules use to change it.
//! Mirrors `sdk/src/table.ts`.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Deserializer, Serialize};

use crate::location::{Cell, Location, ObjectId};
use crate::manifest::{Faces, HandVisibility, Manifest, Prototype, Visibility, Zone};
use crate::rng::Rng;

/// A command that makes no sense: a bug in the pack, never a player's mistake
/// (the engine checks players' actions before they get this far).
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum TableError {
    #[error("no zone {0:?}")]
    NoZone(String),
    #[error("no object {0}")]
    NoObject(ObjectId),
    #[error("no prototype {0:?}")]
    NoPrototype(String),
    #[error("{proto:?} has no state {state:?}")]
    NoState { proto: String, state: String },
    #[error("zone {0:?} is not a grid")]
    NotAGrid(String),
    #[error("zone {0:?} is not a pile, hand or area")]
    NotAList(String),
    #[error("a move into grid {0:?} needs a cell")]
    NeedsCell(String),
    #[error("({}, {}) is not a usable cell of grid {zone:?}", cell.col, cell.row)]
    Unusable { zone: String, cell: Cell },
    #[error("{0} is not a die")]
    NotADie(ObjectId),
    #[error("{0} is still rolling")]
    Rolling(ObjectId),
    #[error("{die} has no face {value}")]
    NoFace { die: ObjectId, value: u32 },
}

type Result<T> = std::result::Result<T, TableError>;

/// Who is reading the table.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Viewer {
    /// The rules' `handle`, which sees every face.
    Everything,
    Seat(String),
    /// Anyone watching without a seat.
    Spectator,
}

impl Viewer {
    pub fn of(seat: Option<&str>) -> Viewer {
        seat.map_or(Viewer::Spectator, |s| Viewer::Seat(s.to_owned()))
    }
}

#[derive(Clone, Debug)]
enum Place {
    Cell {
        zone: String,
        cell: Cell,
        seq: u64,
    },
    /// In a pile, hand or area; the order lives in `Table::lists`.
    List {
        zone: String,
    },
    /// Loose on the table, turned as the pack said, if it did.
    Free([f64; 3], Option<f64>),
}

#[derive(Clone, Debug)]
struct Obj {
    id: ObjectId,
    proto: String,
    owner: Option<String>,
    state: Option<String>,
    face_up: bool,
    value: Option<u32>,
    text: Option<String>,
    place: Place,
}

/// One throw of dice still in the air, and who threw them.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Throw {
    pub seat: String,
    pub dice: Vec<ObjectId>,
}

/// One object as a reader sees it. When its face is hidden from the reader,
/// `proto`, `state`, `value` and `text` are `None`; position and owner are always public.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ObjectView {
    pub id: ObjectId,
    pub proto: Option<String>,
    pub owner: Option<String>,
    pub state: Option<String>,
    pub face_up: bool,
    pub value: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    pub location: Location,
}

/// Which objects `TableView::objects` returns. `proto` and `state` never match
/// objects whose face the reader can't see.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Filter {
    #[serde(default)]
    pub proto: Option<String>,
    /// `Some(None)`: objects with no owner.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub owner: Option<Option<String>>,
    /// `Some(None)`: objects of prototypes without states.
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub state: Option<Option<String>>,
    #[serde(default)]
    pub zone: Option<String>,
}

/// Tells a field that is `null` apart from one that is missing.
fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> std::result::Result<Option<T>, D::Error> {
    T::deserialize(d).map(Some)
}

impl Filter {
    pub fn proto(proto: &str) -> Self {
        Filter {
            proto: Some(proto.into()),
            ..Filter::default()
        }
    }
    pub fn zone(zone: &str) -> Self {
        Filter {
            zone: Some(zone.into()),
            ..Filter::default()
        }
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnOptions {
    #[serde(default)]
    pub owner: Option<String>,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub face_up: Option<bool>,
    /// Written on its face.
    #[serde(default)]
    pub text: Option<String>,
}

#[derive(Clone, Debug)]
pub struct Table {
    manifest: Arc<Manifest>,
    objs: BTreeMap<ObjectId, Obj>,
    lists: BTreeMap<String, Vec<ObjectId>>,
    next_id: u32,
    seq: u64,
    rolling: Vec<Throw>,
    /// Objects shuffled since the aliases were last refreshed.
    pub(crate) shuffled: Vec<ObjectId>,
    /// Whether dice were thrown since the room last cleared this.
    pub(crate) rolled: bool,
    /// Who is acting, which `roll` records as the thrower.
    pub(crate) actor: String,
}

impl Table {
    pub fn new(manifest: Arc<Manifest>) -> Self {
        let lists = manifest
            .zones
            .iter()
            .filter(|(_, z)| !matches!(z, Zone::Grid(_)))
            .map(|(id, _)| (id.clone(), Vec::new()))
            .collect();
        Table {
            manifest,
            objs: BTreeMap::new(),
            lists,
            next_id: 0,
            seq: 0,
            rolling: Vec::new(),
            shuffled: Vec::new(),
            rolled: false,
            actor: String::new(),
        }
    }

    pub fn manifest(&self) -> &Manifest {
        &self.manifest
    }

    pub fn zone(&self, id: &str) -> Result<&Zone> {
        self.manifest
            .zones
            .get(id)
            .ok_or_else(|| TableError::NoZone(id.into()))
    }

    fn get(&self, id: ObjectId) -> Result<&Obj> {
        self.objs.get(&id).ok_or(TableError::NoObject(id))
    }

    fn get_mut(&mut self, id: ObjectId) -> Result<&mut Obj> {
        self.objs.get_mut(&id).ok_or(TableError::NoObject(id))
    }

    fn proto_of(&self, o: &Obj) -> &Prototype {
        &self.manifest.prototypes[&o.proto] // checked when spawned
    }

    pub fn contains(&self, id: ObjectId) -> bool {
        self.objs.contains_key(&id)
    }

    pub fn ids(&self) -> impl Iterator<Item = ObjectId> + '_ {
        self.objs.keys().copied()
    }

    pub fn is_fixed(&self, id: ObjectId) -> bool {
        self.get(id).is_ok_and(|o| self.proto_of(o).fixed)
    }

    pub fn die_sides(&self, id: ObjectId) -> Option<u32> {
        self.get(id).ok().and_then(|o| self.proto_of(o).die_sides())
    }

    /// Dice thrown and not yet settled, oldest throw first.
    pub fn rolling(&self) -> &[Throw] {
        &self.rolling
    }

    pub fn in_flight(&self, id: ObjectId) -> bool {
        self.rolling.iter().any(|t| t.dice.contains(&id))
    }

    /// The pile, hand or area an object is in, and its position there.
    pub fn list_position(&self, id: ObjectId) -> Option<(&str, usize)> {
        match &self.get(id).ok()?.place {
            Place::List { zone } => Some((zone, self.lists[zone].iter().position(|&i| i == id)?)),
            _ => None,
        }
    }

    /// The pile, hand or area's objects, bottom or first to top or last.
    pub fn list(&self, zone: &str) -> Option<&[ObjectId]> {
        self.lists.get(zone).map(Vec::as_slice)
    }

    fn location(&self, o: &Obj) -> Location {
        match &o.place {
            Place::Cell { zone, cell, .. } => Location::Cell {
                zone: zone.clone(),
                cell: *cell,
            },
            Place::Free(at, turn) => Location::Free {
                free: *at,
                turn: *turn,
            },
            Place::List { zone } => match self.manifest.zones[zone] {
                Zone::Area(_) => Location::Zone { zone: zone.clone() },
                _ => Location::Index {
                    zone: zone.clone(),
                    index: self.lists[zone]
                        .iter()
                        .position(|&i| i == o.id)
                        .unwrap_or(0),
                },
            },
        }
    }

    /// Where `viewer` sees the object. A private hand's order is its owner's
    /// business: anyone else sees only that an object is in the hand, not where.
    /// Otherwise sorting your hand, or the place you took a card from, could give
    /// it away. Outward hands (`visibility: "others"`) show their order to all.
    fn location_for(&self, o: &Obj, viewer: &Viewer) -> Location {
        match (&o.place, viewer) {
            (_, Viewer::Everything) => self.location(o),
            (Place::List { zone }, viewer) => match &self.manifest.zones[zone] {
                Zone::Hand(h)
                    if h.visibility == HandVisibility::Owner
                        && *viewer != Viewer::Seat(h.owner.clone()) =>
                {
                    Location::Zone { zone: zone.clone() }
                }
                _ => self.location(o),
            },
            _ => self.location(o),
        }
    }

    pub fn location_of(&self, id: ObjectId) -> Option<Location> {
        self.get(id).ok().map(|o| self.location(o))
    }

    fn visible(&self, o: &Obj, viewer: &Viewer) -> bool {
        if *viewer == Viewer::Everything {
            return true;
        }
        if !o.face_up {
            return false;
        }
        let (Place::List { zone } | Place::Cell { zone, .. }) = &o.place else {
            return true;
        };
        let seat = match viewer {
            Viewer::Seat(s) => Some(s.as_str()),
            _ => None,
        };
        let visibility = match &self.manifest.zones[zone] {
            Zone::Hand(h) => {
                return match h.visibility {
                    HandVisibility::Owner => seat == Some(h.owner.as_str()),
                    HandVisibility::Others => seat != Some(h.owner.as_str()),
                };
            }
            Zone::Pile(p) => &p.visibility,
            Zone::Area(a) => &a.visibility,
            Zone::Grid(g) => &g.visibility,
        };
        match visibility {
            Visibility::Public => true,
            Visibility::Owner => seat.is_some() && o.owner.as_deref() == seat,
            Visibility::Seats(seats) => seat.is_some_and(|s| seats.iter().any(|t| t == s)),
        }
    }

    /// Whether `viewer` can see the object's face.
    pub fn visible_to(&self, id: ObjectId, viewer: &Viewer) -> bool {
        self.get(id).is_ok_and(|o| self.visible(o, viewer))
    }

    /// The whole table, every face shown.
    pub fn reader(&self) -> TableView<'_> {
        TableView {
            table: self,
            viewer: Viewer::Everything,
        }
    }

    /// The table as `viewer` sees it.
    pub fn seen_by(&self, viewer: Viewer) -> TableView<'_> {
        TableView {
            table: self,
            viewer,
        }
    }

    fn in_cell(&self, zone: &str, c: Cell) -> Vec<&Obj> {
        let mut here: Vec<&Obj> = self
            .objs
            .values()
            .filter(|o| matches!(&o.place, Place::Cell { zone: z, cell, .. } if z == zone && *cell == c))
            .collect();
        here.sort_by_key(|o| match o.place {
            Place::Cell { seq, .. } => seq,
            _ => 0,
        });
        here
    }

    // ---- placing

    /// Takes the object out of wherever it is and puts it at `to`, turning it as
    /// the zone says. Checks the destination first, so a failure moves nothing.
    fn place(&mut self, id: ObjectId, to: &Location) -> Result<()> {
        enum Dest {
            Free([f64; 3], Option<f64>),
            Cell(String, Cell),
            List(String, Option<usize>, Option<bool>),
        }
        let dest = match to {
            Location::Free { free, turn } => Dest::Free(*free, turn.map(|t| t.rem_euclid(360.0))),
            Location::Cell { zone, cell } => match self.zone(zone)? {
                Zone::Grid(g) if g.usable(*cell) => Dest::Cell(zone.clone(), *cell),
                Zone::Grid(_) => {
                    return Err(TableError::Unusable {
                        zone: zone.clone(),
                        cell: *cell,
                    });
                }
                _ => return Err(TableError::NotAGrid(zone.clone())),
            },
            Location::Index { zone, .. } | Location::Zone { zone } => {
                let faces = match self.zone(zone)? {
                    Zone::Grid(_) => return Err(TableError::NeedsCell(zone.clone())),
                    Zone::Hand(_) => Some(true),
                    Zone::Pile(p) => p.faces.map(|f| f == Faces::Up),
                    Zone::Area(_) => None,
                };
                let index = match to {
                    Location::Index { index, .. } => Some(*index),
                    _ => None,
                };
                Dest::List(zone.clone(), index, faces)
            }
        };

        self.detach(id)?;
        self.seq += 1;
        let seq = self.seq;
        let o = self.objs.get_mut(&id).ok_or(TableError::NoObject(id))?;
        match dest {
            Dest::Free(at, turn) => o.place = Place::Free(at, turn),
            Dest::Cell(zone, cell) => o.place = Place::Cell { zone, cell, seq },
            Dest::List(zone, index, faces) => {
                o.place = Place::List { zone: zone.clone() };
                if let Some(up) = faces {
                    o.face_up = up;
                }
                let list = self
                    .lists
                    .get_mut(&zone)
                    .expect("every list zone has a list");
                let at = index.unwrap_or(list.len()).min(list.len());
                list.insert(at, id);
            }
        }
        Ok(())
    }

    fn detach(&mut self, id: ObjectId) -> Result<()> {
        let o = self.objs.get(&id).ok_or(TableError::NoObject(id))?;
        if let Place::List { zone } = &o.place {
            let list = self
                .lists
                .get_mut(zone)
                .expect("every list zone has a list");
            list.retain(|&i| i != id);
        }
        Ok(())
    }

    // ---- commands

    pub fn spawn(&mut self, proto: &str, at: &Location, opts: &SpawnOptions) -> Result<ObjectView> {
        let p = self
            .manifest
            .prototypes
            .get(proto)
            .ok_or_else(|| TableError::NoPrototype(proto.into()))?;
        let state = match &opts.state {
            Some(s) if p.states.contains_key(s) => Some(s.clone()),
            Some(s) => {
                return Err(TableError::NoState {
                    proto: proto.into(),
                    state: s.clone(),
                });
            }
            None => p.states.keys().next().cloned(),
        };
        let id = ObjectId(self.next_id);
        let o = Obj {
            id,
            proto: proto.into(),
            owner: opts.owner.clone(),
            state,
            face_up: opts.face_up.unwrap_or(true),
            value: None,
            text: opts.text.clone(),
            place: Place::Free([0.0; 3], None),
        };
        self.objs.insert(id, o);
        if let Err(e) = self.place(id, at) {
            self.objs.remove(&id);
            return Err(e);
        }
        self.next_id += 1;
        Ok(self.reader().object(id).expect("just spawned"))
    }

    pub fn move_to(&mut self, id: ObjectId, to: &Location) -> Result<ObjectView> {
        if self.in_flight(id) {
            return Err(TableError::Rolling(id));
        }
        self.place(id, to)?;
        Ok(self.reader().object(id).expect("just moved"))
    }

    pub fn remove(&mut self, id: ObjectId) -> Result<()> {
        if self.in_flight(id) {
            return Err(TableError::Rolling(id));
        }
        self.detach(id)?;
        self.objs.remove(&id);
        Ok(())
    }

    pub fn set_state(&mut self, id: ObjectId, state: &str) -> Result<ObjectView> {
        let o = self.get(id)?;
        if !self.proto_of(o).states.contains_key(state) {
            return Err(TableError::NoState {
                proto: o.proto.clone(),
                state: state.into(),
            });
        }
        self.get_mut(id)?.state = Some(state.into());
        Ok(self.reader().object(id).expect("exists"))
    }

    pub fn set_owner(&mut self, id: ObjectId, owner: Option<&str>) -> Result<ObjectView> {
        self.get_mut(id)?.owner = owner.map(str::to_owned);
        Ok(self.reader().object(id).expect("exists"))
    }

    /// Turns a die, by hand as it were, so that it shows `value`.
    pub fn set_value(&mut self, id: ObjectId, value: u32) -> Result<ObjectView> {
        self.get(id)?;
        let sides = self.die_sides(id).ok_or(TableError::NotADie(id))?;
        if self.in_flight(id) {
            return Err(TableError::Rolling(id));
        }
        if !(1..=sides).contains(&value) {
            return Err(TableError::NoFace { die: id, value });
        }
        self.get_mut(id)?.value = Some(value);
        Ok(self.reader().object(id).expect("exists"))
    }

    /// Turns the object over, or face up or down if `face_up` says which.
    pub fn flip(&mut self, id: ObjectId, face_up: Option<bool>) -> Result<ObjectView> {
        let o = self.get_mut(id)?;
        o.face_up = face_up.unwrap_or(!o.face_up);
        Ok(self.reader().object(id).expect("exists"))
    }

    pub fn shuffle(&mut self, zone: &str, rng: &mut Rng) -> Result<()> {
        let list = self
            .lists
            .get_mut(zone)
            .ok_or_else(|| TableError::NotAList(zone.into()))?;
        *list = rng.shuffle(list);
        self.shuffled.extend(list.iter().copied());
        Ok(())
    }

    /// Throws dice. They have no value until they settle, and nothing can touch
    /// them meanwhile.
    pub fn roll(&mut self, dice: &[ObjectId]) -> Result<()> {
        for &id in dice {
            if self.die_sides(id).is_none() {
                return Err(if self.contains(id) {
                    TableError::NotADie(id)
                } else {
                    TableError::NoObject(id)
                });
            }
            if self.in_flight(id) {
                return Err(TableError::Rolling(id));
            }
        }
        if dice.is_empty() {
            return Ok(());
        }
        for &id in dice {
            self.get_mut(id)?.value = None;
        }
        self.rolling.push(Throw {
            seat: self.actor.clone(),
            dice: dice.to_vec(),
        });
        self.rolled = true;
        Ok(())
    }

    /// The oldest throw lands with these faces.
    pub(crate) fn land(&mut self, values: &[u32]) -> Option<Throw> {
        if self.rolling.is_empty() {
            return None;
        }
        let throw = self.rolling.remove(0);
        for (&id, &v) in throw.dice.iter().zip(values) {
            if let Ok(o) = self.get_mut(id) {
                o.value = Some(v);
            }
        }
        Some(throw)
    }

    /// The engine's invariant, checked after every hook: no cell or pile over capacity.
    pub(crate) fn over_capacity(&self) -> Option<&'static str> {
        let mut counts: BTreeMap<(&str, i32, i32), u32> = BTreeMap::new();
        for o in self.objs.values() {
            if let Place::Cell { zone, cell, .. } = &o.place {
                *counts.entry((zone, cell.col, cell.row)).or_default() += 1;
            }
        }
        for ((zone, ..), n) in counts {
            if let Zone::Grid(g) = &self.manifest.zones[zone]
                && n > g.capacity()
            {
                return Some("That square is full.");
            }
        }
        for (zone, list) in &self.lists {
            if let Zone::Pile(p) = &self.manifest.zones[zone]
                && p.capacity.is_some_and(|c| list.len() > c as usize)
            {
                return Some("That pile is full.");
            }
        }
        None
    }
}

/// The table read by one reader: everything, or one seat's view.
#[derive(Clone, Debug)]
pub struct TableView<'a> {
    table: &'a Table,
    viewer: Viewer,
}

/// A view that owns a copy of the table, for code that can't hold a borrow (a
/// script host's callbacks). Read it through `view`.
#[derive(Clone, Debug)]
pub struct OwnedView {
    table: Table,
    viewer: Viewer,
}

impl OwnedView {
    pub fn view(&self) -> TableView<'_> {
        self.table.seen_by(self.viewer.clone())
    }
}

impl<'a> TableView<'a> {
    pub fn viewer(&self) -> &Viewer {
        &self.viewer
    }

    pub fn zone(&self, id: &str) -> Result<&'a Zone> {
        self.table.zone(id)
    }

    /// A copy of this view that borrows nothing.
    pub fn to_owned_view(&self) -> OwnedView {
        OwnedView {
            table: self.table.clone(),
            viewer: self.viewer.clone(),
        }
    }

    fn hidden(&self, o: &Obj) -> bool {
        !self.table.visible(o, &self.viewer)
    }

    fn show(&self, o: &Obj) -> ObjectView {
        let hidden = self.hidden(o);
        ObjectView {
            id: o.id,
            proto: (!hidden).then(|| o.proto.clone()),
            owner: o.owner.clone(),
            state: if hidden { None } else { o.state.clone() },
            face_up: o.face_up,
            value: if hidden { None } else { o.value },
            text: if hidden { None } else { o.text.clone() },
            location: self.table.location_for(o, &self.viewer),
        }
    }

    pub fn object(&self, id: ObjectId) -> Option<ObjectView> {
        self.table.objs.get(&id).map(|o| self.show(o))
    }

    /// In id order, which is the order they were spawned in.
    pub fn objects(&self, f: &Filter) -> Vec<ObjectView> {
        self.table
            .objs
            .values()
            .filter(|o| {
                f.proto
                    .as_ref()
                    .is_none_or(|p| !self.hidden(o) && o.proto == *p)
                    && f.owner.as_ref().is_none_or(|w| o.owner == *w)
                    && f.state
                        .as_ref()
                        .is_none_or(|s| !self.hidden(o) && o.state == *s)
                    && f.zone.as_ref().is_none_or(|z| match &o.place {
                        Place::Cell { zone, .. } | Place::List { zone } => zone == z,
                        Place::Free(..) => false,
                    })
            })
            .map(|o| self.show(o))
            .collect()
    }

    pub fn usable(&self, zone: &str, c: Cell) -> bool {
        matches!(self.table.manifest.zones.get(zone), Some(Zone::Grid(g)) if g.usable(c))
    }

    /// Every usable cell of a grid, row by row.
    pub fn cells(&self, zone: &str) -> Result<Vec<Cell>> {
        let Zone::Grid(g) = self.table.zone(zone)? else {
            return Err(TableError::NotAGrid(zone.into()));
        };
        let all = (0..g.rows as i32)
            .flat_map(|row| (0..g.cols as i32).map(move |col| Cell::new(col, row)));
        Ok(all.filter(|&c| g.usable(c)).collect())
    }

    /// What is on a cell, bottom of the stack first.
    pub fn grid_at(&self, zone: &str, c: Cell) -> Result<Vec<ObjectView>> {
        let Zone::Grid(_) = self.table.zone(zone)? else {
            return Err(TableError::NotAGrid(zone.into()));
        };
        Ok(self
            .table
            .in_cell(zone, c)
            .into_iter()
            .map(|o| self.show(o))
            .collect())
    }

    pub fn grid_top(&self, zone: &str, c: Cell) -> Result<Option<ObjectView>> {
        Ok(self.grid_at(zone, c)?.pop())
    }

    /// A pile, hand or area's objects, bottom or first to top or last.
    pub fn pile(&self, zone: &str) -> Result<Vec<ObjectView>> {
        let list = self
            .table
            .lists
            .get(zone)
            .ok_or_else(|| TableError::NotAList(zone.into()))?;
        Ok(list
            .iter()
            .map(|id| self.show(&self.table.objs[id]))
            .collect())
    }
}
