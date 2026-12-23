import { base } from "./types";

const textures: Record<string,string> = {
  eyes:"glasses", ears2:"ears", jumpsuit:"uniform", outerClothing:"suit",
  left:"hand_l", right:"hand_r", pocket1:"pocket", pocket2:"pocket",
  suitstorage:"suit_storage",
};

export function SlotIcon({ slot }: { slot: string }) {
  return <img className="slot-icon" src={base()+"data/hud/"+(textures[slot] || slot)+".png"} alt="" data-slot-icon={slot}/>;
}
