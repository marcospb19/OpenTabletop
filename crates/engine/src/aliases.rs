//! Per-seat object ids.
//!
//! Clients never see engine ids. Each viewer knows each object by an alias of its
//! own, and an object gets a new alias for a viewer whenever its face stops being
//! visible to them, or it is shuffled. Otherwise a player could follow a card they
//! once saw into the stock, or through a shuffle.
//!
//! To anyone but its owner, a hand is a bag: whenever an object enters it, every
//! object in it gets a new alias for them. Otherwise they could tell a card that
//! went back into a hand (a bid changed, a card just drawn) from the rest, and
//! see when it comes out again. (Its order is hidden too: see `Table::location_for`.)
//!
//! Aliases are opaque: drawn from a stream of their own (so aliasing never
//! changes the game's random numbers), never a counter. The generator has to be
//! a cryptographic one, since clients see what it gives (see `rng`). A counter handed out in
//! engine-id order would let a client match a reshuffled deck's new aliases to
//! the order the cards were spawned in, which packs usually know.

use std::collections::{BTreeMap, BTreeSet};

use crate::location::ObjectId;
use crate::manifest::Zone;
use crate::rng::{Rng, Seed, Stream};
use crate::table::{Table, Viewer};

#[derive(Clone, Debug, Default)]
struct Book {
    alias: BTreeMap<ObjectId, String>,
    object: BTreeMap<String, ObjectId>,
    visible: BTreeSet<ObjectId>,
    /// Objects in hands this viewer doesn't own, and which hand.
    in_hands: BTreeMap<ObjectId, String>,
}

impl Book {
    fn forget(&mut self, id: ObjectId) {
        if let Some(a) = self.alias.remove(&id) {
            self.object.remove(&a);
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct Aliases {
    rng: Rng,
    books: BTreeMap<Viewer, Book>,
}

impl Aliases {
    pub(crate) fn new(seed: &Seed) -> Self {
        Aliases {
            rng: Rng::new(seed, Stream::Aliases),
            books: BTreeMap::new(),
        }
    }

    /// Forgets every alias, for a new game.
    pub(crate) fn clear(&mut self) {
        self.books.clear();
    }

    /// Brings every viewer's aliases up to date with the table. Returns whether
    /// anything was revealed: a face newly visible to anyone, or a shuffle.
    pub(crate) fn refresh(&mut self, table: &mut Table, viewers: &[Viewer]) -> bool {
        let shuffled = std::mem::take(&mut table.shuffled);
        let mut revealed = !shuffled.is_empty();
        let Aliases { rng, books } = self;
        for v in viewers {
            let book = books.entry(v.clone()).or_default();
            let now: BTreeSet<ObjectId> =
                table.ids().filter(|&id| table.visible_to(id, v)).collect();
            let hidden: Vec<ObjectId> = book.visible.difference(&now).copied().collect();
            let gone: Vec<ObjectId> = book
                .alias
                .keys()
                .copied()
                .filter(|&id| !table.contains(id))
                .collect();
            for id in hidden
                .into_iter()
                .chain(gone)
                .chain(shuffled.iter().copied())
            {
                book.forget(id);
            }
            let in_hands: BTreeMap<ObjectId, String> = table
                .ids()
                .filter_map(|id| {
                    let (zone, _) = table.list_position(id)?;
                    match table.zone(zone) {
                        Ok(Zone::Hand(h)) if *v != Viewer::Seat(h.owner.clone()) => {
                            Some((id, zone.to_owned()))
                        }
                        _ => None,
                    }
                })
                .collect();
            let entered: BTreeSet<&String> = in_hands
                .iter()
                .filter(|(id, zone)| book.in_hands.get(id) != Some(zone))
                .map(|(_, zone)| zone)
                .collect();
            for (id, zone) in &in_hands {
                if entered.contains(zone) {
                    book.forget(*id);
                }
            }
            revealed |= now.difference(&book.visible).next().is_some();
            for id in table.ids() {
                if !book.alias.contains_key(&id) {
                    let alias = loop {
                        let a = format!("{:08x}", rng.next_u32());
                        if !book.object.contains_key(&a) {
                            break a;
                        }
                    };
                    book.object.insert(alias.clone(), id);
                    book.alias.insert(id, alias);
                }
            }
            book.visible = now;
            book.in_hands = in_hands;
        }
        revealed
    }

    pub(crate) fn alias_of(&self, viewer: &Viewer, id: ObjectId) -> Option<&str> {
        self.books.get(viewer)?.alias.get(&id).map(String::as_str)
    }

    pub(crate) fn resolve(&self, viewer: &Viewer, alias: &str) -> Option<ObjectId> {
        self.books.get(viewer)?.object.get(alias).copied()
    }
}
