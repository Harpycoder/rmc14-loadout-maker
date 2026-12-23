const gear = (id, q = 1) => ({ id, q });

export function riflemanFixture(revision) {
  const mag = "CMMagazineRifleM54C";
  const pack = (id, item, n) => ({
    ...gear(id),
    contents: [gear(item, n)],
  });
  return {
    v: 1,
    role: "CMRifleman",
    revision,
    name: "Rifleman test loadout",
    slots: {
      suitstorage: gear("RMCWeaponRifleM54C"),
      head: gear("ArmorHelmetM10"),
      outerClothing: gear("RMCArmorM3MediumCarrier"),
      jumpsuit: gear("RMCJumpsuitMarinePatch"),
      back: pack("CMBackpackMarine", "CMMagazineRifleM54CAP", 1),
      belt: pack("CMBeltMarine", mag, 4),
      pocket1: pack("RMCPouchMagazine", mag, 3),
      pocket2: pack("RMCPouchMagazine", mag, 3),
      gloves: gear("CMHandsBlackMarine"),
      shoes: gear("CMBootsBlackFilled"),
    },
    hands: { left: gear("RMCBinoculars") },
    sources: {},
  };
}
