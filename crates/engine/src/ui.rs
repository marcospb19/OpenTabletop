//! Declarative panels from the `ui` hook. Mirrors `sdk/src/ui.ts`.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tone {
    Normal,
    Muted,
    Strong,
    Good,
    Bad,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ButtonIcon {
    Flag,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum UiNode {
    Text {
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        tone: Option<Tone>,
        /// What it says where there's hardly room.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        short: Option<String>,
    },
    /// A die's face, drawn as small as the words beside it.
    Die {
        value: u32,
    },
    /// Whoever plays a seat, with a word or number of the pack's.
    Player {
        seat: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        note: Option<Note>,
    },
    Button {
        id: String,
        label: String,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        disabled: bool,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        primary: bool,
        /// What it says once pressed, if it takes a second press. That's between the
        /// player and the button: only the second one gets here.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        confirm: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        icon: Option<ButtonIcon>,
        /// Drawn as plain writing: one of many choices in a table.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        quiet: bool,
        /// The one of them the player has chosen.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        chosen: bool,
    },
    /// A line for the player to write in, and a button that sends it.
    Field {
        id: String,
        label: String,
        max: usize,
        send: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        example: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        choice: Option<FieldChoice>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        disabled: bool,
    },
    Row {
        children: Vec<UiNode>,
    },
    Table {
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        head: Vec<TableCell>,
        rows: Vec<Vec<TableCell>>,
    },
}

/// Something to choose beside a field, which goes along with what's written.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct FieldChoice {
    pub label: String,
    pub from: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum TableCell {
    Text(String),
    Number(f64),
    Node(UiNode),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Note {
    Text(String),
    Number(f64),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PanelPlace {
    Left,
    Right,
    Bottom,
    Top,
    Modal,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Panel {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub place: PanelPlace,
    /// Always in view, also where the other panels are put away.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    pub body: Vec<UiNode>,
}

pub fn text(text: impl Into<String>) -> UiNode {
    UiNode::Text {
        text: text.into(),
        tone: None,
        short: None,
    }
}

pub fn button(id: impl Into<String>, label: impl Into<String>) -> UiNode {
    UiNode::Button {
        id: id.into(),
        label: label.into(),
        disabled: false,
        primary: false,
        confirm: None,
        icon: None,
        quiet: false,
        chosen: false,
    }
}

/// What there is to know about a button before pressing it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ButtonSeen<'a> {
    pub id: &'a str,
    pub disabled: bool,
    /// Whether it takes a second press, as what can't be taken back does.
    pub confirm: bool,
}

/// What there is to know about a field before writing in it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct FieldSeen<'a> {
    pub id: &'a str,
    /// The most characters it takes.
    pub max: usize,
    pub choice: Option<&'a FieldChoice>,
    pub disabled: bool,
}

/// Every node in `panels`, those in rows and tables too.
fn nodes_in(panels: &[Panel]) -> Vec<&UiNode> {
    fn walk<'a>(node: &'a UiNode, out: &mut Vec<&'a UiNode>) {
        out.push(node);
        match node {
            UiNode::Row { children } => children.iter().for_each(|c| walk(c, out)),
            UiNode::Table { rows, .. } => rows.iter().flatten().for_each(|c| {
                if let TableCell::Node(n) = c {
                    walk(n, out);
                }
            }),
            _ => {}
        }
    }
    let mut out = Vec::new();
    panels
        .iter()
        .flat_map(|p| &p.body)
        .for_each(|n| walk(n, &mut out));
    out
}

/// Every button in `panels`: what a press is checked against.
pub fn buttons_in(panels: &[Panel]) -> Vec<ButtonSeen<'_>> {
    let seen = |node| match node {
        &UiNode::Button {
            ref id,
            disabled,
            ref confirm,
            ..
        } => Some(ButtonSeen {
            id,
            disabled,
            confirm: confirm.is_some(),
        }),
        _ => None,
    };
    nodes_in(panels).into_iter().filter_map(seen).collect()
}

/// Every field in `panels`: what's written is checked against them.
pub fn fields_in(panels: &[Panel]) -> Vec<FieldSeen<'_>> {
    let seen = |node| match node {
        &UiNode::Field {
            ref id,
            max,
            ref choice,
            disabled,
            ..
        } => Some(FieldSeen {
            id,
            max,
            choice: choice.as_ref(),
            disabled,
        }),
        _ => None,
    };
    nodes_in(panels).into_iter().filter_map(seen).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn panels_read_as_the_sdk_writes_them_and_buttons_are_found_anywhere() {
        let panels: Vec<Panel> = serde_json::from_value(json!([{
            "id": "p", "place": "bottom", "body": [
                {"kind": "text", "text": "Hi", "tone": "muted"},
                {"kind": "button", "id": "resign", "label": "Resign", "confirm": "Yes, resign", "icon": "flag"},
                {"kind": "button", "id": "roll", "label": "Roll", "primary": true},
                {"kind": "row", "children": [{"kind": "button", "id": "a", "label": "A", "disabled": true}]},
                {"kind": "table", "rows": [["Ones", 3, {"kind": "button", "id": "score:ones", "label": "+3"}]]}
            ]
        }]))
        .unwrap();
        let seen = |id, disabled, confirm| ButtonSeen {
            id,
            disabled,
            confirm,
        };
        assert_eq!(
            buttons_in(&panels),
            [
                seen("resign", false, true),
                seen("roll", false, false),
                seen("a", true, false),
                seen("score:ones", false, false)
            ]
        );
        let round = serde_json::to_value(&panels).unwrap();
        assert_eq!(
            round[0]["body"][1],
            json!({"kind": "button", "id": "resign", "label": "Resign", "confirm": "Yes, resign", "icon": "flag"})
        );
        assert_eq!(
            round[0]["body"][2],
            json!({"kind": "button", "id": "roll", "label": "Roll", "primary": true})
        );
    }

    #[test]
    fn fields_read_as_the_sdk_writes_them_and_are_found_anywhere() {
        let json = json!([{
            "id": "p", "place": "bottom", "body": [
                {"kind": "field", "id": "clue", "label": "Your clue", "max": 30, "send": "Give clue", "example": "ocean",
                 "choice": {"label": "How many words", "from": ["1", "2"]}},
                {"kind": "row", "children": [
                    {"kind": "field", "id": "name", "label": "Name", "max": 8, "send": "Save", "disabled": true}
                ]}
            ]
        }]);
        let panels: Vec<Panel> = serde_json::from_value(json.clone()).unwrap();
        let choice = FieldChoice {
            label: "How many words".into(),
            from: vec!["1".into(), "2".into()],
        };
        let seen = |id, max, choice, disabled| FieldSeen {
            id,
            max,
            choice,
            disabled,
        };
        assert_eq!(
            fields_in(&panels),
            [
                seen("clue", 30, Some(&choice), false),
                seen("name", 8, None, true)
            ]
        );
        assert!(buttons_in(&panels).is_empty());
        assert_eq!(serde_json::to_value(&panels).unwrap(), json);
    }

    #[test]
    fn a_score_sheet_reads_and_writes_as_the_sdk_has_it() {
        let sheet = json!([{
            "id": "sheet", "place": "right", "pinned": true, "body": [{
                "kind": "table",
                "head": ["", {"kind": "player", "seat": "p1", "note": 12.0}, {"kind": "player", "seat": "p2"}],
                "rows": [[
                    {"kind": "row", "children": [
                        {"kind": "die", "value": 1},
                        {"kind": "text", "text": "Ones", "short": ""}
                    ]},
                    {"kind": "button", "id": "pick:ones", "label": "3", "quiet": true, "chosen": true},
                    ""
                ]]
            }]
        }]);
        let panels: Vec<Panel> = serde_json::from_value(sheet.clone()).unwrap();
        assert_eq!(buttons_in(&panels)[0].id, "pick:ones");
        assert_eq!(serde_json::to_value(&panels).unwrap(), sheet);
    }
}
