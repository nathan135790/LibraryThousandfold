const M = "library-thousandfold";
const DATA = "modules/" + M + "/data/";
const F1 = "grand-library-first-floor-atrium", F2 = "grand-library-second-floor";
const read = async p => { const r = await fetch(DATA+p); if (!r.ok) throw new Error(p+" HTTP "+r.status); return r.json(); };
const gm = () => { if (!game.user?.isGM || game.system.id !== "dnd5e") throw new Error("Requires a D&D 5e GM."); };
const source = (d, key) => d.getFlag(M,"source") === key;
const findScene = id => game.scenes.find(s => source(s,id));
const ensure = async (collection, cls, data) => collection.find(d => source(d,data.flags[M].source)) ?? await cls.create(data);
const nameSlug = s => s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
// Scene creation deliberately precedes every optional document import.
// Keep a separate lock so the emergency scene-only command and the full
// importer can share one creation without making duplicate scenes.
let inFlight, sceneInFlight, lastImportReport;
export function importSecondFloorScene() {
  gm();
  const existing=findScene(F2);
  if(existing) return Promise.resolve(existing);
  if(sceneInFlight) return sceneInFlight;
  sceneInFlight=(async()=>{
    const data=await read("scenes/grand-library-second-floor.json");
    const existing=findScene(F2);
    if(existing) return existing;
    const created=await Scene.create({...data,tokens:[]});
    if(!created) throw new Error("Foundry did not create the second-floor scene.");
    return created;
  })().finally(()=>{sceneInFlight=undefined;});
  return sceneInFlight;
}
export function getSecondFloorImportReport() { gm(); return lastImportReport; }
export function importSecondFloor() {
  gm();
  if(inFlight) return inFlight;
  inFlight=importAll().finally(()=>{inFlight=undefined;});
  return inFlight;
}
async function importAll() {
  const report={sceneId:null,sceneName:null,complete:false,created:{},reused:{},failures:[]};
  lastImportReport=report;
  const count=(kind,status)=>{report[status][kind]=(report[status][kind]??0)+1;};
  const fail=(kind,name,error)=>{
    const message=error?.message??String(error);
    report.failures.push({kind,name,message});
    console.error(M,"Import failed:",kind,name,error);
  };
  const attempt=async(kind,name,fn)=>{
    try{return await fn();}
    catch(error){fail(kind,name,error);return undefined;}
  };
  const load=(path)=>attempt("source file",path,()=>read(path));
  const doc=async(kind,collection,cls,data,matchName=false)=>{
    const existing=collection.find(d=>source(d,data.flags[M].source)||(matchName&&d.name===data.name));
    if(existing){count(kind,"reused");return existing;}
    const result=await cls.create(data);
    if(!result)throw new Error("Foundry returned no created document.");
    count(kind,"created");return result;
  };
  const hadScene=!!findScene(F2);
  let scene;
  try {scene=await importSecondFloorScene();}
  catch(error){
    fail("scene","Grand Library — F2",error);
    ui.notifications.error("Thousandfold: second-floor scene failed to import. See console.");
    throw error;
  }
  report.sceneId=scene.id;report.sceneName=scene.name;
  count("scene",hadScene?"reused":"created");
  // Each source file and each document is independent: failed content
  // cannot prevent the scene or other valid documents from being imported.
  const [actors,items,plan,tables,journals]=await Promise.all([
    load("actors/second-floor-actors.json"),load("items/second-floor-items.json"),
    load("second-floor/token-plan.json"),load("tables/second-floor-tables.json"),
    load("journals/second-floor-journals.json")]);
  for(const a of actors??[])await attempt("actor",a.name,async()=>{
    const actor=await doc("actor",game.actors,Actor,a);
    await globalThis.LibraryThousandfold?.configureGeneratedActor?.(actor);
    return actor;
  });
  for(const i of items??[])await attempt("item",i.name,()=>doc("item",game.items,Item,i,true));
  // Track initial staff placement separately from token position. This
  // permits retrying missing staff after a partial import, but does not
  // respawn an NPC the GM intentionally removes after successful placement.
  const placed=new Set(scene.getFlag(M,"f2PlacedStaff")??[]);
  for(const p of plan??[]){
    if(placed.has(p.source)){count("token","reused");continue;}
    await attempt("token",p.source,async()=>{
      const a=game.actors.find(x=>source(x,p.source));
      if(!a)throw new Error("Required staff actor is unavailable.");
      const existing=scene.tokens.find(t=>t.getFlag(M,"initialStaff")===p.source||t.actorId===a.id);
      if(existing){count("token","reused");}
      else{
        const t=a.prototypeToken.toObject();delete t._id;
        const data={...t,x:p.position[0],y:p.position[1],actorId:a.id,actorLink:false,name:a.name,disposition:0,
          flags:{...(t.flags??{}),[M]:{...(t.flags?.[M]??{}),initialStaff:p.source}}};
        const created=await scene.createEmbeddedDocuments("Token",[data]);
        if(!created?.length)throw new Error("Foundry returned no created token.");
        count("token","created");
      }
      placed.add(p.source);
      await scene.setFlag(M,"f2PlacedStaff",[...placed]);
    });
  }
  for(const [name,entries] of Object.entries(tables??{})){
    const id="f2-table-"+nameSlug(name);
    await attempt("roll table",name,()=>doc("roll table",game.tables,RollTable,{
      name,formula:"1d"+entries.length,flags:{[M]:{source:id}},
      results:entries.map((text,i)=>({type:CONST.TABLE_RESULT_TYPES?.TEXT??0,text,description:text,range:[i+1,i+1],weight:1,drawn:false}))
    }));
  }
  for(const [name,content] of Object.entries(journals??{})){
    const id="f2-journal-"+nameSlug(name);
    await attempt("journal",name,()=>doc("journal",game.journal,JournalEntry,{
      name:"Thousandfold — "+name,ownership:{default:0},flags:{[M]:{source:id}},
      pages:[{name,type:"text",text:{content:"<p>"+content+"</p>",format:1},ownership:{default:0}}]
    }));
  }
  const macro={name:"Thousandfold — Library GM Controls",type:"script",command:"LibraryThousandfold.openLibraryPanel()",ownership:{default:0},flags:{[M]:{source:"f2-control-macro"}}};
  await attempt("macro",macro.name,()=>doc("macro",game.macros,Macro,macro));
  await attempt("scene flag","f2ImportComplete",()=>scene.setFlag(M,"f2ImportComplete",report.failures.length===0));
  report.complete=report.failures.length===0;
  console.info(M,"Second-floor import report",report);
  if(report.failures.length){
    console.table(report.failures);
    ui.notifications.warn("Thousandfold: second-floor scene is available; "+report.failures.length+" content import issue(s). See console; retry missing content.");
  }else ui.notifications.info("Thousandfold: second floor and encounter content imported. Existing scene edits preserved.");
  return scene;
}
const destinations={main_stair:{f1:[3958,4725],f2:[4011,3889]},book_elevator:{f1:[3125,4710],f2:[3101,3820]},staff_spiral:{f1:[4932,4710],f2:[4947,3820]}};
export async function travelLibrary(route) {
  gm(); const current=canvas.scene, direction=source(current,F1)?"f2":source(current,F2)?"f1":null;
  if (!direction || !destinations[route]) throw new Error("Select an atrium floor and a valid route.");
  const target=findScene(direction==="f2"?F2:F1);
  if (!target) throw new Error("Import both floors before travel.");
  const selected=canvas.tokens.controlled;
  if (!selected.length) throw new Error("Select the tokens to move.");
  if (game.combat?.started && game.combat.scene?.id===current.id) throw new Error("End active combat before changing floors.");
  if (!await Dialog.confirm({title:"Move selected tokens?",content:"<p>Confirm that the landing is clear and the group may use this route. Tokens move between scenes; inspect the destination afterwards.</p>",yes:()=>true,no:()=>false,defaultYes:false})) return;
  const [x,y]=destinations[route], step=target.grid.size;
  const copies=selected.map((token,i)=>{const data=token.document.toObject();delete data._id;delete data._stats;data.x=Math.max(0,Math.min(target.width-step,Math.round(x/step)*step+(i%3-1)*step));data.y=Math.max(0,Math.min(target.height-step,Math.round(y/step)*step+Math.floor(i/3)*step));return data;});
  const originals=selected.map(t=>t.id);
  const created=await target.createEmbeddedDocuments("Token",copies);
  if (created.length!==copies.length) { await target.deleteEmbeddedDocuments("Token",created.map(t=>t.id)); throw new Error("Incomplete travel; original tokens retained."); }
  // Destination copies already exist; retain them if source deletion fails to avoid losing token data.
  await current.deleteEmbeddedDocuments("Token",originals);
  await target.view();
  ui.notifications.info("Tokens moved. GM may activate destination scene for players.");
}
export async function setLibraryAlert(level) {gm();if(!Number.isInteger(level)||level<0||level>3)throw new Error("Invalid alert.");if(!canvas.scene||![F1,F2].some(id=>source(canvas.scene,id)))throw new Error("Open a library floor first.");await canvas.scene.setFlag(M,"securityAlert",level);ui.notifications.info(["Normal operations","Suspicious: question visitors","Breach: manually lock relevant doors; summon guardians","Emergency: evacuate and contain"][level]);}
export async function libraryRoll(name) {gm();const entries=(await read("tables/second-floor-tables.json"))[name];if(!entries)throw new Error("Unknown table");const roll=await new Roll("1d"+entries.length).evaluate();const message=entries[roll.total-1];await ChatMessage.create({content:"<strong>"+name+"</strong><p>"+message+"</p>",whisper:game.users.filter(u=>u.isGM).map(u=>u.id)});return message;}
export async function spawnLibraryActor(id) {gm();if(!canvas.scene)throw new Error("Open a scene.");const a=game.actors.find(x=>source(x,id));if(!a)throw new Error("Import actor first.");const t=a.prototypeToken.toObject();delete t._id;const p=canvas.tokens.controlled[0]?.document;const step=canvas.scene.grid.size;const x=p?p.x+step:Math.floor(canvas.scene.width/2/step)*step;const y=p?p.y:Math.floor(canvas.scene.height*.7/step)*step;return canvas.scene.createEmbeddedDocuments("Token",[{...t,x,y,actorId:a.id,actorLink:false}]);}
export async function openLibraryPanel(){
 gm();const data=await read("actors/second-floor-actors.json"),tables=await read("tables/second-floor-tables.json");
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const options=data.filter(a=>a.prototypeToken.disposition===-1||a.flags[M].placeholder).map(a=>'<option value="'+esc(a.flags[M].source)+'">'+esc(a.name)+'</option>').join("");
 const alert=canvas.scene?.getFlag(M,"securityAlert")??0;
 const content='<p>Alert '+alert+' (manual security response)</p><div><button data-alert="0">Normal</button><button data-alert="1">Suspicious</button><button data-alert="2">Breach</button><button data-alert="3">Emergency</button></div><hr><p>GM travel: select tokens and confirm clear landing.</p><button data-route="main_stair">Grand stairs</button><button data-route="book_elevator">Book elevator</button><button data-route="staff_spiral">Staff spiral</button><hr><p>Roll privately:</p>'+Object.keys(tables).map(n=>'<button data-table="'+esc(n)+'">'+esc(n)+'</button>').join("")+'<hr><select name="actor">'+options+'</select><button data-spawn="1">Spawn near selected token</button><button data-oswald="1">Oswald controls</button>';
 const run=fn=>Promise.resolve().then(fn).catch(e=>{console.error(M,e);ui.notifications.error(e.message);});
 new Dialog({title:"Thousandfold — Library GM Controls",content,buttons:{close:{label:"Close"}},render:html=>{html.find("[data-alert]").on("click",e=>run(()=>setLibraryAlert(Number(e.currentTarget.dataset.alert))));html.find("[data-route]").on("click",e=>run(()=>travelLibrary(e.currentTarget.dataset.route)));html.find("[data-table]").on("click",e=>run(()=>libraryRoll(e.currentTarget.dataset.table)));html.find("[data-spawn]").on("click",()=>run(()=>spawnLibraryActor(html.find('[name="actor"]').val())));html.find("[data-oswald]").on("click",()=>run(()=>globalThis.LibraryThousandfold.openOswaldTimePanel()));}}).render(true);
}
