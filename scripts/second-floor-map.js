const M="library-thousandfold", F2="grand-library-second-floor", REV="unlabeled-8000-v1";
const root="modules/"+M+"/data/";
const read=async p=>{const r=await fetch(root+p);if(!r.ok)throw new Error(p+" HTTP "+r.status);return r.json();};
const moduleScene=()=>game.scenes.find(s=>s.getFlag(M,"source")===F2);
const plain=d=>typeof d.toObject==="function"?d.toObject():d;
const wallKey=d=>{const w=plain(d);return JSON.stringify([w.c,w.move,w.sight,w.sound,w.light,w.dir,w.door,w.flags?.[M]?.purpose]);};
const lightKey=d=>{const l=plain(d),c=l.config??{};return JSON.stringify([l.x,l.y,l.hidden??false,c.dim,c.bright,c.color,c.alpha,c.animation?.type,c.animation?.speed,c.animation?.intensity]);};
const same=(live,expected,key)=>{const a=Array.from(live,key).sort(),b=expected.map(key).sort();return a.length===b.length&&a.every((v,i)=>v===b[i]);};
export function matchesSecondFloorGeometry(scene,old){return same(scene.walls,old.walls,wallKey)&&same(scene.lights,old.lights,lightKey);}
let pending;
export function upgradeSecondFloorMap({artOnly=false,forceGeometry=false,confirm=true}={}){
 if(!game.user?.isGM)throw new Error("Only a GM may upgrade the second floor.");
 if(pending)return pending;
 pending=upgrade({artOnly,forceGeometry,confirm}).finally(()=>pending=undefined);return pending;
}
async function upgrade({artOnly,forceGeometry,confirm}){
 const scene=moduleScene();
 if(!scene)throw new Error("Import the second-floor scene first.");
 const data=await read("scenes/grand-library-second-floor.json"),old=await read("second-floor/legacy-geometry-v150.json");
 const current=scene.background?.src;
 if(scene.width!==data.width||scene.height!==data.height||scene.grid.size!==data.grid.size)throw new Error("Scene dimensions or grid have changed; adjust the map manually.");
 if(scene.getFlag(M,"mapRevision")===REV && (!forceGeometry||scene.getFlag(M,"geometryRevision")===REV))return scene;
 if(current!==old.background&&current!==data.background.src)throw new Error("This scene has custom background artwork; no automatic replacement was made.");
 const matching=matchesSecondFloorGeometry(scene,old);
 const replaceGeometry=!artOnly&&(matching||forceGeometry);
 if(!replaceGeometry&&!artOnly){
   ui.notifications.warn("Thousandfold: existing wall/light geometry differs from defaults. No map changes made. Run upgradeSecondFloorMap({artOnly:true}) to retain your geometry, or upgradeSecondFloorMap({forceGeometry:true}) to replace it after a backup.");
   return scene;
 }
 if(confirm && !await Dialog.confirm({title:"Update second-floor map?",content:replaceGeometry?"<p>Apply the approved unlabeled map and aligned walls/lights. A hidden backup scene will preserve the current map, walls, lights, tokens and edits. Existing token positions will not move.</p>":"<p>Replace only the background image. Current walls, doors and lights will stay in place and may require manual alignment. A hidden backup scene will be created.</p>",yes:()=>true,no:()=>false,defaultYes:false}))return scene;
 // Back up the full scene before mutating it. The backup is not identified as a module source.
 const backup=scene.toObject();delete backup._id;delete backup._stats;delete backup.thumb;backup.active=false;backup.navigation=false;backup.name=scene.name+" — backup before unlabeled map";backup.navName="";backup.flags={...(backup.flags??{})};backup.flags[M]={...(backup.flags[M]??{})};delete backup.flags[M].source;
 const saved=await Scene.create(backup);if(!saved)throw Error("Could not create backup; original scene untouched.");
 if(replaceGeometry){
   const existingWalls=Array.from(scene.walls),existingLights=Array.from(scene.lights);
   // Preserve live door state for corresponding named doors.
   const doorStates=new Map(existingWalls.filter(w=>w.door).map(w=>[w.getFlag(M,"purpose"),w.ds]));
   const walls=data.walls.map(w=>({...w,ds:w.door&&doorStates.has(w.flags[M].purpose)?doorStates.get(w.flags[M].purpose):w.ds}));
   let newWalls=[],newLights=[];
   try{
     newWalls=await scene.createEmbeddedDocuments("Wall",walls);
     if(newWalls.length!==walls.length)throw Error("Incomplete wall creation.");
     newLights=await scene.createEmbeddedDocuments("AmbientLight",data.lights);
     if(newLights.length!==data.lights.length)throw Error("Incomplete light creation.");
   }catch(e){
     if(newWalls.length)await scene.deleteEmbeddedDocuments("Wall",newWalls.map(w=>w.id));
     if(newLights.length)await scene.deleteEmbeddedDocuments("AmbientLight",newLights.map(l=>l.id));
     throw e;
   }
   await scene.deleteEmbeddedDocuments("Wall",existingWalls.map(w=>w.id));
   await scene.deleteEmbeddedDocuments("AmbientLight",existingLights.map(l=>l.id));
 }
 await scene.update({"background.src":data.background.src,"background.offsetX":data.background.offsetX??0,"background.offsetY":data.background.offsetY??0});
 await scene.setFlag(M,"mapRevision",REV);
 if(replaceGeometry)await scene.setFlag(M,"geometryRevision",REV);
 await scene.setFlag(M,"verticalConnections",data.flags[M].verticalConnections);
 await scene.setFlag(M,"mapBackupId",saved.id);
 ui.notifications.info("Thousandfold: unlabeled second-floor map updated. Backup: "+saved.name+". Review doorways, token positions and travel landings.");
 return scene;
}
export async function promptSecondFloorMapUpgrade(){
 if(!game.user?.isGM)return;
 const scene=moduleScene();if(!scene||scene.getFlag(M,"mapRevision")===REV)return;
 try{await upgradeSecondFloorMap();}catch(error){console.error(M,"Second-floor map upgrade failed",error);ui.notifications.warn("Thousandfold map update: "+error.message);}
}
