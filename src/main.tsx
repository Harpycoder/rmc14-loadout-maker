import { createRoot } from "react-dom/client";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./style.css";
import "./hud.css";
import { App } from "./App";
const root = createRoot(document.getElementById("root")!);
async function read(name: string) {
  const r = await fetch(import.meta.env.BASE_URL + "data/" + name + ".json");
  if (!r.ok) throw Error("Catalog download failed (" + r.status + ")");
  return r.json();
}
Promise.all([read("catalog"), read("credits")])
  .then(([c, credits]) => root.render(<App c={c} credits={credits} />))
  .catch((e) =>
    root.render(
      <main>
        <h1>Catalog unavailable</h1>
        <p>{e.message}</p>
        <button onClick={() => location.reload()}>Retry</button>
      </main>,
    ),
  );
