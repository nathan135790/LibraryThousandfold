import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const M="library-thousandfold";
const text=readFileSync(new URL("../scripts/second-floor.js",import.meta.url),"utf8");
const api=await import("data:text/javascript;base64,"+Buffer.from(text).toString("base64"));
const tagged=(name,id)=>({name,flags:{[M]:{source:id}}});
const fixtures={
  "scenes/grand-library-second-floor.json":tagged("Second Floor","grand-library-second-floor"),
  "actors/second-floor-actors.json":[tagged("Broken Staff","f2-broken-staff"),tagged("Good Staff","f2-good-staff")],
  "items/second-floor-items.json":[tagged("Broken Item","f2-item-broken"),tagged("Good Item","f2-item-good")],
  "second-floor/token-plan.json":[{source:"f2-broken-staff",position:[10,10]},{source:"f2-good-staff",position:[20,20]}],
  "tables/second-floor-tables.json":{"Test Table":["Result"]},
  "journals/second-floor-journals.json":{"Test Journal":"Notes"}
};
let nextId=0;
function wrap(data){
  const copy=structuredClone(data);copy.id="id"+(++nextId);
  copy.getFlag=(m,k)=>copy.flags?.[m]?.[k];
  copy.setFlag=async(m,k,v)=>{copy.flags??={};copy.flags[m]??={};copy.flags[m][k]=v;};
  return copy;
}
function setup(){
  const order=[], faults=new Set(), missing=new Set();
  globalThis.game={user:{isGM:true},system:{id:"dnd5e"},scenes:[],actors:[],items:[],tables:[],journal:[],macros:[]};
  globalThis.ui={notifications:{info(){},warn(){},error(){}}};
  globalThis.CONST={TABLE_RESULT_TYPES:{TEXT:0}};
  globalThis.fetch=async url=>{
    const path=url.split("/data/")[1];
    return missing.has(path)?{ok:false,status:404}:{ok:true,json:async()=>structuredClone(fixtures[path])};
  };
  function cls(kind,collection,augment=()=>{}){
    return {create:async d=>{
      order.push(kind+":"+d.name);
      if(faults.has(d.name))throw Error("Simulated validation error: "+d.name);
      const doc=wrap(d);augment(doc);collection.push(doc);return doc;
    }};
  }
  globalThis.Actor=cls("actor",game.actors,a=>{a.prototypeToken={toObject:()=>({name:a.name})};});
  globalThis.Item=cls("item",game.items);
  globalThis.RollTable=cls("table",game.tables);
  globalThis.JournalEntry=cls("journal",game.journal);
  globalThis.Macro=cls("macro",game.macros);
  globalThis.Scene=cls("scene",game.scenes,s=>{
    s.tokens=[];
    s.createEmbeddedDocuments=async(type,rows)=>{
      assert.equal(type,"Token");
      const created=rows.map(wrap);s.tokens.push(...created);return created;
    };
  });
  return {order,faults,missing};
}
test("scene first, independent failures, retry, no duplicate or respawn",async()=>{
  const {order,faults}=setup();faults.add("Broken Staff");faults.add("Broken Item");
  const scene=await api.importSecondFloor();
  assert.equal(order[0],"scene:Second Floor");
  assert.equal(game.scenes.length,1);
  assert.equal(scene.tokens.length,1);assert.equal(game.items.length,1);
  assert.equal(game.tables.length,1);assert.equal(game.journal.length,1);assert.equal(game.macros.length,1);
  assert.equal(api.getSecondFloorImportReport().complete,false);
  assert(api.getSecondFloorImportReport().failures.some(f=>f.name==="Broken Item"));
  assert.equal(scene.getFlag(M,"f2ImportComplete"),false);
  scene.customEdit="keep me";scene.tokens[0].x=999;
  faults.clear();assert.equal(await api.importSecondFloor(),scene);
  assert.equal(game.scenes.length,1);assert.equal(game.actors.length,2);assert.equal(game.items.length,2);
  assert.equal(scene.tokens.length,2);assert.equal(scene.tokens[0].x,999);assert.equal(scene.customEdit,"keep me");
  assert.equal(api.getSecondFloorImportReport().complete,true);
  scene.tokens.pop();await api.importSecondFloor();assert.equal(scene.tokens.length,1);
  assert.equal(game.macros.length,1);assert.equal(game.tables.length,1);assert.equal(game.journal.length,1);
});
test("optional missing JSON does not prevent scene; scene-only works and retry fills gaps",async()=>{
  const {missing}=setup();missing.add("items/second-floor-items.json");
  const [a,b]=await Promise.all([api.importSecondFloorScene(),api.importSecondFloorScene()]);
  assert.equal(a,b);assert.equal(game.scenes.length,1);assert.equal(game.actors.length,0);
  await api.importSecondFloor();assert.equal(game.scenes.length,1);
  assert.equal(game.actors.length,2);assert.equal(game.items.length,0);assert.equal(a.tokens.length,2);
  assert.equal(api.getSecondFloorImportReport().complete,false);
  missing.clear();await api.importSecondFloor();assert.equal(game.items.length,2);assert.equal(api.getSecondFloorImportReport().complete,true);
});
test("scene validation error is reported and can be retried",async()=>{
  const {faults}=setup();faults.add("Second Floor");await assert.rejects(api.importSecondFloor(),/Simulated validation error/);
  assert.equal(game.actors.length,0);assert.equal(api.getSecondFloorImportReport().failures[0].kind,"scene");
  faults.clear();assert(await api.importSecondFloor());assert.equal(game.scenes.length,1);
});
test("already-imported unmarked staff token is recognized, not duplicated or moved",async()=>{
  setup();const scene=await api.importSecondFloorScene();const actor=await Actor.create(fixtures["actors/second-floor-actors.json"][1]);
  await scene.createEmbeddedDocuments("Token",[{name:actor.name,actorId:actor.id,x:777,y:888}]);
  await api.importSecondFloor();assert.equal(scene.tokens.length,2);assert.equal(scene.tokens[0].x,777);
  assert.equal(scene.getFlag(M,"f2ImportComplete"),true);
});
