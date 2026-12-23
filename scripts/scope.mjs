export const PIN = "f22090d4726aa4af08c01ab0b646089f12cf28f1";
const squadRoles = {
  CMRifleman: ["UNMC Rifleman", "ColMarTechEquipment"],
  CMHospitalCorpsman: [
    "Hospital Corpsman",
    "ColMarTechMedicalEquipment",
    "ColMarTechMedicalGear",
  ],
  CMCombatTech: [
    "Combat Technician",
    "ColMarTechSCTEquipment",
    "ColMarTechSCTGear",
  ],
  CMSquadLeader: ["Squad Leader", "ColMarTechSLEquipment", "ColMarTechSLGear"],
  CMFireteamLeader: [
    "Fireteam Leader",
    "ColMarTechFLEquipment",
    "ColMarTechFLGear",
  ],
  CMSmartGunOperator: [
    "Smartgun Operator",
    "ColMarTechSGEquipment",
    "ColMarTechSGGear",
  ],
  CMWeaponsSpecialist: [
    "Weapons Specialist",
    "ColMarTechSWSEquipment",
    "ColMarTechSWSGear",
  ],
};
export const roles = Object.fromEntries(
  Object.entries(squadRoles).map(([id, [name, ...vendors]]) => [
    id,
    {
      name,
      department: "Squad",
      ship: "USS Almayer",
      vendors: [...vendors, "ColMarTechGuns", "ColMarTechSurplus"],
      requisitions: "CMCargoCatalog",
    },
  ]),
);
export const vendorLocations = Object.fromEntries(
  Object.values(roles)
    .flatMap((role) => role.vendors)
    .map((id) => [id, "Squad prep rooms"]),
);
const shipRoles = {
  "Auxiliary Support": {
    CMPilotDropship: [
      "Dropship Pilot",
      "ColMarTechDropshipCrewEquipment",
      "ColMarTechDropshipCrewWeapon",
    ],
    CMPilotGunship: [
      "Gunship Pilot",
      "ColMarTechDropshipCrewEquipment",
      "ColMarTechDropshipCrewWeapon",
    ],
    CMDropshipCrewChief: [
      "Dropship Crew Chief",
      "ColMarTechDropshipCrewEquipment",
      "ColMarTechDropshipCrewWeapon",
    ],
    CMVehicleCrewman: [
      "Vehicle Crewman",
      "ColMarTechVehicleCrewmanEquipment",
      "ColMarTechVehicleCrewmanWeapon",
    ],
  },
  "Military Police": {
    CMMilitaryPolice: ["Military Police", "ColMarTechMilitaryPoliceEquipment"],
    CMMilitaryWarden: ["Military Warden", "ColMarTechWardenEquipment"],
    CMChiefMP: ["Chief MP", "ColMarTechWardenEquipment"],
  },
  Medical: {
    CMDoctor: ["Doctor", "ColMarTechCrewMedicalEquipment", "CMVendorMedical"],
    CMCMO: [
      "Chief Medical Officer",
      "ColMarTechCrewMedicalEquipment",
      "CMVendorMedical",
    ],
    CMNurse: ["Nurse", "ColMarTechCrewMedicalEquipment", "CMVendorMedical"],
    CMResearcher: [
      "Researcher",
      "ColMarTechCrewMedicalEquipment",
      "CMVendorMedical",
    ],
  },
  Engineering: {
    CMChiefEngineer: ["Chief Engineer", "ColMarTechCrewMaintTech"],
    CMOrdnanceTech: ["Ordnance Technician", "ColMarTechMunitions"],
    CMMaintTech: ["Maintenance Technician", "ColMarTechCrewMaintTech"],
  },
  Requisitions: {
    CMQuartermaster: [
      "Logistics Officer",
      "ColMarTechCargo",
      "ColMarTechCargoGuns",
      "ColMarTechCargoAmmo",
    ],
    CMCargoTech: [
      "Requisitions Technician",
      "ColMarTechCargo",
      "ColMarTechCargoGuns",
      "ColMarTechCargoAmmo",
    ],
  },
};
for (const [department, jobs] of Object.entries(shipRoles))
  for (const [id, [name, ...vendors]] of Object.entries(jobs))
    roles[id] = {
      name,
      department,
      ship: "USS Almayer",
      vendors,
      requisitions: "CMCargoCatalog",
    };
Object.assign(vendorLocations, {
  ColMarTechDropshipCrewEquipment: "Hangar",
  ColMarTechDropshipCrewWeapon: "Hangar",
  ColMarTechVehicleCrewmanEquipment: "Vehicle prep",
  ColMarTechVehicleCrewmanWeapon: "Vehicle prep",
  ColMarTechMilitaryPoliceEquipment: "Brig",
  ColMarTechWardenEquipment: "Brig",
  ColMarTechCrewMedicalEquipment: "Medbay",
  CMVendorTool: "Engineering and squad technician prep",
  ColMarTechMarineMedical: "Medical supplies",
  CMVendorMedical: "Medbay",
  CMVendorChemistry: "Medbay chemistry",
  ColMarTechCrewMaintTech: "Maintenance",
  ColMarTechMunitions: "Munitions",
});
export const specialist = "ColMarTechSWSGear";
