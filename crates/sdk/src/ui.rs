//! What `sdk/src/ui.ts` has to put panels together with.

pub use opentabletop_engine::Panel;
pub use opentabletop_engine::ui::{PanelPlace, TableCell, Tone, UiNode, button, text};

pub fn text_in(tone: Tone, text: impl Into<String>) -> UiNode {
    UiNode::Text {
        text: text.into(),
        tone: Some(tone),
        short: None,
    }
}

/// The button for what the player most likely wants.
pub fn primary_button(id: impl Into<String>, label: impl Into<String>) -> UiNode {
    let mut node = button(id, label);
    if let UiNode::Button { primary, .. } = &mut node {
        *primary = true;
    }
    node
}

pub fn row(children: Vec<UiNode>) -> UiNode {
    UiNode::Row { children }
}
