//! The names a pack gives things, as enums of its own.

use std::borrow::Cow;

use serde::de::{DeserializeOwned, Error};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

/// What a pack calls its seats, or its grids, or its prototypes: an enum with one
/// variant for each, or for each kind of them. Derive it:
///
/// ```
/// use opentabletop_sdk::Name;
///
/// #[derive(Clone, Copy, PartialEq, Eq, Name)]
/// enum Color { Red, DarkBlue }
///
/// #[derive(Clone, Copy, PartialEq, Eq, Name)]
/// enum Proto {
///     #[name("d6")]
///     Die,
///     /// One for each color.
///     #[name("{0}-disc")]
///     Disc(Color),
/// }
///
/// assert_eq!(Color::DarkBlue.id(), "dark-blue");
/// assert_eq!(Proto::Disc(Color::Red).id(), "red-disc");
/// assert!(Proto::from_id("d6") == Some(Proto::Die));
/// assert_eq!(Proto::ALL.len(), 3);
/// ```
///
/// A name only goes where the pack has such a thing. This compiles:
///
/// ```
/// # use opentabletop_sdk::{Game, SeenTable};
/// fn right<G: Game>(table: &SeenTable<G>, grid: G::Grid) {
///     table.grid(grid);
/// }
/// ```
///
/// and this doesn't:
///
/// ```compile_fail
/// # use opentabletop_sdk::{Game, SeenTable};
/// fn wrong<G: Game>(table: &SeenTable<G>, area: G::Area) {
///     table.grid(area);
/// }
/// ```
///
/// The manifest, the table and the state have a variant as its text, so renaming
/// one also renames it in games that were recorded.
pub trait Name: Copy + Eq + Serialize + DeserializeOwned + 'static {
    /// All of them, in the order they're declared in.
    const ALL: &'static [Self];

    /// Its text in the manifest.
    fn id(self) -> &'static str;

    fn from_id(id: &str) -> Option<Self>;
}

/// Names of things that the manifest describes, one by one.
pub trait Part: Name {
    /// What the manifest says of it, as `sdk/src/manifest.ts` has it, but for what
    /// the SDK knows: a seat's `id` and a zone's `kind`. [`json!`](crate::json) can
    /// write it.
    fn describe(self) -> Value;
}

/// For a pack that has no such thing: `type Grid = NoNames;`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, crate::Name)]
pub enum NoNames {}

impl Part for NoNames {
    fn describe(self) -> Value {
        match self {}
    }
}

/// The texts of names that are made of others, in the order of `ALL`.
#[doc(hidden)]
pub struct Texts<N: 'static>(Vec<(N, String)>);

impl<N: Name> Texts<N> {
    pub fn new(text: impl Fn(N) -> String) -> Self {
        let texts: Vec<_> = N::ALL.iter().map(|&n| (n, text(n))).collect();
        for (i, (_, text)) in texts.iter().enumerate() {
            let twice = texts[..i].iter().any(|(_, t)| t == text);
            assert!(!twice, "two names are both {text:?}");
        }
        Texts(texts)
    }

    pub fn of(&self, name: N) -> &str {
        let found = self.0.iter().find(|(n, _)| *n == name);
        &found.expect("`ALL` has all of them").1
    }

    pub fn find(&self, text: &str) -> Option<N> {
        let found = self.0.iter().find(|(_, t)| t == text);
        found.map(|(n, _)| *n)
    }
}

/// A name the engine gave, which it can only have from the manifest.
pub(crate) fn known<N: Name>(id: &str) -> N {
    N::from_id(id).unwrap_or_else(|| panic!("the pack has nothing called {id:?} there"))
}

/// What a derived `Deserialize` does.
#[doc(hidden)]
pub fn read_name<'de, D: Deserializer<'de>, N: Name>(deserializer: D) -> Result<N, D::Error> {
    let id = Cow::<str>::deserialize(deserializer)?;
    N::from_id(&id).ok_or_else(|| {
        let names: Vec<_> = N::ALL.iter().map(|n| n.id()).collect();
        D::Error::custom(format!("{id:?} is not one of {}", names.join(", ")))
    })
}
