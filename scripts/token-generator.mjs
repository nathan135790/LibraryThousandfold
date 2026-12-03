// Optional integration with Foundry Token Generator's documented 0.1.0 API.
export const MODULE = "library-thousandfold";
export const GENERATOR = "foundry-token-generator";
const id = name => MODULE + ":" + name;
const assets = "modules/" + MODULE + "/assets/";
const roles = {
  librarian: {occupation:"Librarian",art:"librarian"},
  guard: {occupation:"Scholar Guard",art:"scholar-guard"}
};
// Stable source flags AND original generic names: never opt in renamed, named,
// or unrelated actors. Legacy second-floor actor IDs remain valid.
const sources = new Map([
  ["grand-library-librarian",["librarian","Grand Library Librarian","Librarian"]],
  ["scholar-guard",["guard","Scholar Guard"]],
  ["f2-male-librarian",["librarian","Male Librarian","Librarian"]],
  ["f2-female-librarian",["librarian","Female Librarian","Librarian"]],
  ["f2-male-scholar-guard",["guard","Male Scholar Guard","Scholar Guard"]],
  ["f2-female-scholar-guard",["guard","Female Scholar Guard","Scholar Guard"]]
]);
const names = {
  male: ["Bob","Arthur","Edwin","Thomas","Felix","Hugo","Marcus","Alaric","Gareth","Roland","Cedric","Oscar"],
  female: ["Sally","Alice","Evelyn","Clara","Beatrice","Iris","Edith","Matilda","Agnes","Rosalie","Celia","Miriam"],
  neutral: ["Morgan","Robin","Rowan","Avery","Ash","Sage","Quinn","Briar"]
};
export function buildBundle() {
  return {
    schemaVersion:1,
    imagePools:Object.entries(roles).map(([key,role])=>({
      id:id(key+"-images"),
      // These are the only verified staff images shipped by this library.
      // Add new entries with their own explicit metadata, not a guessed gender.
      entries:[{path:assets+"tokens/"+role.art+".webp",portrait:assets+"portraits/"+role.art+".webp",weight:1,attributes:{gender:"female",ancestry:"human"}}]
    })),
    namePools:Object.entries(names).map(([gender,entries])=>({
      id:id(gender+"-names"),entries:entries.map(value=>gender==="neutral"?{value}:{value,attributes:{gender}})
    })),
    profiles:Object.entries(roles).map(([key,role])=>({
      id:id(key),occupation:role.occupation,automatic:true,duplicateMode:"scene",
      namingTemplate:"{firstName} the {occupation}",imagePoolIds:[id(key+"-images")],
      metadataDictionary:{gender:["male","female"],ancestry:["human","elf","dwarf"]},
      rules:["male","female"].map(gender=>({
        id:id(key+"-"+gender),priority:100,
        conditions:{attribute:"gender",operator:"equals",value:gender},
        actions:[{type:"selectFromPool",target:"firstName",poolId:id(gender+"-names")}]
      })),
      fallbackNamePoolIds:[id("neutral-names")]
    }))
  };
}
export function profileForActor(actor) {
  if (!actor || actor.isToken || actor.type!=="npc" || actor.prototypeToken?.actorLink!==false) return null;
  if (actor.getFlag(GENERATOR,"generated")?.permanent) return null;
  const match=sources.get(actor.getFlag(MODULE,"source"));
  return match && match.slice(1).includes(actor.name) ? id(match[0]) : null;
}
let registeredApi;
let warnedApi;
export function registerLibraryProfiles(api) {
  if (!api || typeof api.registerBundle!=="function" || typeof api.assignProfileToActor!=="function") return false;
  if (registeredApi===api) return true;
  try {
    api.registerBundle(buildBundle());
    registeredApi=api;
    return true;
  } catch (error) {
    if (warnedApi!==api) {console.warn(MODULE,"Token Generator profiles not registered:",error);warnedApi=api;}
    return false;
  }
}
function activeApi() {
  const module=globalThis.game?.modules?.get(GENERATOR);
  return module?.active ? module.api : undefined;
}
const pending=new WeakMap();
export async function configureGeneratedActor(actor, api=activeApi()) {
  if (!globalThis.game?.user?.isGM || !registerLibraryProfiles(api)) return false;
  const profile=profileForActor(actor);
  if (!profile || actor.getFlag(GENERATOR,"assignment")!==undefined) return false;
  if (pending.has(actor)) return pending.get(actor);
  const task=(async()=>{
    try { await api.assignProfileToActor(actor,profile);return true; }
    catch(error){console.warn(MODULE,"NPC profile assignment skipped:",actor.name,error);return false;}
  })();
  pending.set(actor,task);
  try {return await task;} finally {pending.delete(actor);}
}
export async function configureLibraryTokenGenerator(api=activeApi()) {
  if (!registerLibraryProfiles(api) || !globalThis.game?.user?.isGM) return 0;
  let assigned=0;
  for(const actor of game.actors) if(await configureGeneratedActor(actor,api)) assigned++;
  return assigned;
}
if (typeof Hooks!=="undefined") {
  // Register on every client; the actual world actor writes are GM-only.
  // Either startup order works because the generator exposes its API at init.
  Hooks.on(GENERATOR+".ready",api=>{void configureLibraryTokenGenerator(api);});
  Hooks.once("ready",()=>{void configureLibraryTokenGenerator();});
  globalThis.LibraryThousandfold=Object.assign(globalThis.LibraryThousandfold??{},{
    configureGeneratedActor,configureLibraryTokenGenerator
  });
}
