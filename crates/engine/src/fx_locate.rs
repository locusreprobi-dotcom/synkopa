//! Where an effect lives, by id.
//!
//! Effects are reached two ways, and callers say which one they mean:
//!
//! - **Addressable**: every effect the project can name by id. [`Project::locate_fx`],
//!   [`Project::locate_fx_mut`], [`Project::addressable_fx`] and
//!   [`Project::addressable_fx_mut`] answer for lookups by identity: id collisions, error and
//!   key bookkeeping, "is this effect still in the project".
//! - **Slot**: an effect that sits directly in an insert's serial chain, with its position.
//!   [`Project::fx_slot`], [`Project::fx_slot_mut`] and [`Project::chain_fx`] answer for the
//!   chain itself: moving, removing and inserting slots, sidechain selection on an insert,
//!   saving a chain, and the processors the graph builds per slot.
//!
//! Today every addressable effect is a slot, so both answer the same. A slot that hosts a
//! patch of its own effects (#679) will make the addressable set larger; [`FxAt::owner`] then
//! names the slot that holds an inner effect. The slot API stays slot-only.

use crate::model::{Fx, Id, Insert, Project};

/// An effect found by id, read-only.
#[derive(Clone, Copy, Debug)]
pub struct FxAt<'a> {
    /// The insert whose chain holds the effect (or the slot that owns it).
    pub insert: &'a Insert,
    /// The position in `insert.fx` of the slot that is, or holds, the effect.
    pub slot: usize,
    /// The slot effect that holds this one, when it is not a slot itself. Always `None` until
    /// a slot can hold effects of its own.
    pub owner: Option<Id>,
    pub fx: &'a Fx,
}

/// An effect found by id, to change in place. Holds the insert's id, not the insert, so the
/// effect can be borrowed mutably.
#[derive(Debug)]
pub struct FxAtMut<'a> {
    pub insert: Id,
    pub slot: usize,
    pub owner: Option<Id>,
    pub fx: &'a mut Fx,
}

impl Project {
    /// The slot in an insert's chain whose effect has this id. Slot-only: it does not look
    /// inside a slot. Use it for operations on the chain (move, remove, put in place).
    pub fn fx_slot(&self, fx_id: Id) -> Option<FxAt<'_>> {
        self.inserts
            .iter()
            .find_map(|m| m.fx.iter().position(|f| f.id == fx_id).map(|slot| FxAt { insert: m, slot, owner: None, fx: &m.fx[slot] }))
    }

    /// [`Project::fx_slot`], to change the slot's effect in place.
    pub fn fx_slot_mut(&mut self, fx_id: Id) -> Option<FxAtMut<'_>> {
        self.inserts.iter_mut().find_map(|m| {
            let insert = m.id;
            m.fx.iter_mut().enumerate().find(|(_, f)| f.id == fx_id).map(|(slot, fx)| FxAtMut { insert, slot, owner: None, fx })
        })
    }

    /// Every slot effect, insert by insert in project order and slot by slot in chain order.
    pub fn chain_fx(&self) -> impl Iterator<Item = FxAt<'_>> {
        self.inserts.iter().flat_map(|m| m.fx.iter().enumerate().map(move |(slot, fx)| FxAt { insert: m, slot, owner: None, fx }))
    }

    /// Any effect the project can address by this id.
    pub fn locate_fx(&self, fx_id: Id) -> Option<FxAt<'_>> {
        self.addressable_fx().find(|at| at.fx.id == fx_id)
    }

    /// [`Project::locate_fx`], to change the effect in place.
    pub fn locate_fx_mut(&mut self, fx_id: Id) -> Option<FxAtMut<'_>> {
        self.addressable_fx_mut().find(|at| at.fx.id == fx_id)
    }

    /// Every addressable effect, insert by insert in project order and slot by slot in chain
    /// order (a slot's own effects, once there are any, follow it).
    pub fn addressable_fx(&self) -> impl Iterator<Item = FxAt<'_>> {
        self.chain_fx()
    }

    /// [`Project::addressable_fx`], to change effects in place.
    pub fn addressable_fx_mut(&mut self) -> impl Iterator<Item = FxAtMut<'_>> {
        self.inserts.iter_mut().flat_map(|m| {
            let insert = m.id;
            m.fx.iter_mut().enumerate().map(move |(slot, fx)| FxAtMut { insert, slot, owner: None, fx })
        })
    }

    /// The insert and slot effect with this id: [`Project::fx_slot`] in the shape callers
    /// have used since before it existed. Slot-only, like it.
    pub fn find_fx(&self, fx_id: Id) -> Option<(&Insert, &Fx)> {
        self.fx_slot(fx_id).map(|at| (at.insert, at.fx))
    }
}

#[cfg(test)]
mod tests {
    use crate::catalog::new_fx;
    use crate::model::{Fx, FxKind, Id, Insert, Project};

    fn fx(id: Id, kind: FxKind) -> Fx {
        new_fx(id, kind, 120.0)
    }

    fn project() -> Project {
        let mut p = Project::empty();
        let base = p.inserts[0].clone();
        let insert = |id: Id, fx: Vec<Fx>| Insert { id, fx, ..base.clone() };
        p.inserts = vec![
            insert(0, vec![fx(10, FxKind::Eq), fx(11, FxKind::Comp)]),
            insert(1, vec![]),
            insert(2, vec![fx(20, FxKind::Reverb), fx(21, FxKind::Delay), fx(22, FxKind::Eq)]),
        ];
        p
    }

    #[test]
    fn slot_lookup_names_insert_and_position() {
        let p = project();
        let at = p.fx_slot(21).unwrap();
        assert_eq!((at.insert.id, at.slot, at.owner, at.fx.kind), (2, 1, None, FxKind::Delay));
        let at = p.fx_slot(10).unwrap();
        assert_eq!((at.insert.id, at.slot), (0, 0));
    }

    #[test]
    fn missing_ids_are_none_everywhere() {
        let mut p = project();
        for id in [0, 1, 2, 12, 99] {
            assert!(p.fx_slot(id).is_none(), "slot {id}");
            assert!(p.fx_slot_mut(id).is_none(), "slot mut {id}");
            assert!(p.locate_fx(id).is_none(), "locate {id}");
            assert!(p.locate_fx_mut(id).is_none(), "locate mut {id}");
            assert!(p.find_fx(id).is_none(), "find {id}");
        }
        p.inserts.iter_mut().for_each(|m| m.fx.clear());
        assert_eq!(p.addressable_fx().count(), 0);
        assert_eq!(p.addressable_fx_mut().count(), 0);
    }

    #[test]
    fn mutation_changes_only_the_named_effect() {
        let mut p = project();
        let before = p.clone();
        let at = p.fx_slot_mut(20).unwrap();
        assert_eq!((at.insert, at.slot, at.owner), (2, 0, None));
        at.fx.bypass = true;
        let at = p.locate_fx_mut(11).unwrap();
        assert_eq!((at.insert, at.slot, at.owner), (0, 1, None));
        at.fx.mix = 0.25;
        assert!(p.find_fx(20).unwrap().1.bypass);
        assert_eq!(p.find_fx(11).unwrap().1.mix, 0.25);
        for at in before.chain_fx().filter(|at| ![20, 11].contains(&at.fx.id)) {
            assert_eq!(p.find_fx(at.fx.id).unwrap().1, at.fx, "effect {} changed", at.fx.id);
        }
    }

    #[test]
    fn iteration_order_is_the_old_traversal() {
        let mut p = project();
        let old: Vec<(u64, u64)> = p.inserts.iter().flat_map(|m| m.fx.iter().map(|f| (m.id, f.id))).collect();
        let chain: Vec<(u64, u64)> = p.chain_fx().map(|at| (at.insert.id, at.fx.id)).collect();
        let addressable: Vec<(u64, u64)> = p.addressable_fx().map(|at| (at.insert.id, at.fx.id)).collect();
        let addressable_mut: Vec<(u64, u64)> = p.addressable_fx_mut().map(|at| (at.insert, at.fx.id)).collect();
        assert_eq!(chain, old);
        assert_eq!(addressable, old);
        assert_eq!(addressable_mut, old);
        let slots: Vec<usize> = p.chain_fx().map(|at| at.slot).collect();
        assert_eq!(slots, [0, 1, 0, 1, 2]);
    }

    #[test]
    fn slot_and_addressable_agree_while_every_effect_is_a_slot() {
        let p = project();
        for at in p.chain_fx() {
            let (s, l) = (p.fx_slot(at.fx.id).unwrap(), p.locate_fx(at.fx.id).unwrap());
            assert_eq!((s.insert.id, s.slot, s.owner), (l.insert.id, l.slot, l.owner));
            assert!(std::ptr::eq(s.fx, l.fx));
            assert!(std::ptr::eq(p.find_fx(at.fx.id).unwrap().1, s.fx));
        }
    }

    #[test]
    fn mutable_iteration_reaches_every_effect() {
        let mut p = project();
        for at in p.addressable_fx_mut() {
            at.fx.bypass = true;
        }
        assert!(p.chain_fx().all(|at| at.fx.bypass));
    }
}
