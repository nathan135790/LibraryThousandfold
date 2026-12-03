import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {buildBundle,profileForActor,registerLibraryProfiles,configureGeneratedActor,configureLibraryTokenGenerator,GENERATOR,MODULE} from "../scripts/token-generator.mjs";
const actor=(source,name,extra={})=>({
  type:"npc",name,prototypeToken:{actorLink:false},
  getFlag(m,k){return m===MODULE&&k==="source"?source:this.flags?.[m]?.[k];},...extra
});
test("self-contained bundles, real assets, gender-specific rules",()=>{
  const b=buildBundle();
  assert.equal(b.profiles.length,2);
  for(const profile of b.profiles){
    for(const pool of profile.imagePoolIds){
      const images=b.imagePools.find(p=>p.id===pool).entries;
      for(const image of images){
        for(const path of [image.path,image.portrait])assert(existsSync(new URL("../"+path.replace("modules/"+MODULE+"/",""),import.meta.url)));
        const rule=profile.rules.find(r=>r.conditions.value===image.attributes.gender);
        assert(rule);
        const names=b.namePools.find(p=>p.id===rule.actions[0].poolId).entries;
        assert(names.every(n=>n.attributes.gender===image.attributes.gender));
      }
    }
    assert(profile.automatic);
    assert.equal(profile.namingTemplate,"{firstName} the {occupation}");
    assert.equal(profile.duplicateMode,"scene");
    for(const rule of profile.rules) assert(b.namePools.some(p=>p.id===rule.actions[0].poolId));
  }
});
test("stable source and original names, no named NPCs or linked actors",()=>{
  assert.equal(profileForActor(actor("grand-library-librarian","Librarian")),MODULE+":librarian");
  assert.equal(profileForActor(actor("f2-male-librarian","Male Librarian")),MODULE+":librarian");
  assert.equal(profileForActor(actor("f2-female-scholar-guard","Female Scholar Guard")),MODULE+":guard");
  assert.equal(profileForActor(actor("grand-library-librarian","Named NPC")),null);
  assert.equal(profileForActor(actor("oswald-pendlewick","Oswald Pendlewick")),null);
  assert.equal(profileForActor(actor("unrelated","Librarian")),null);
  assert.equal(profileForActor(actor("scholar-guard","Scholar Guard",{prototypeToken:{actorLink:true}})),null);
  assert.equal(profileForActor(actor("scholar-guard","Scholar Guard",{flags:{[GENERATOR]:{generated:{permanent:true}}}})),null);
});
test("optional registration, once per client, GM-only, preserve opt-out and assignments",async()=>{
  const a=actor("grand-library-librarian","Grand Library Librarian");
  const b=actor("scholar-guard","Scholar Guard",{flags:{[GENERATOR]:{assignment:{enabled:false}}}});
  const c=actor("f2-male-scholar-guard","Male Scholar Guard",{flags:{[GENERATOR]:{assignment:{profileId:"custom:guard",enabled:true}}}});
  const d=actor("oswald-pendlewick","Oswald Pendlewick");
  let registered=0;const assigned=[];
  const api={registerBundle(bundle){registered++;assert.equal(bundle.schemaVersion,1);},async assignProfileToActor(a,p){assigned.push(p);a.flags={[GENERATOR]:{assignment:{profileId:p,enabled:true}}};}};
  globalThis.game={user:{isGM:false},actors:[a,b,c,d]};
  assert.equal(await configureLibraryTokenGenerator(undefined),0);
  assert.equal(await configureLibraryTokenGenerator(api),0);
  assert.equal(registered,1);
  game.user.isGM=true;
  assert.equal(await configureLibraryTokenGenerator(api),1);
  assert.equal(await configureLibraryTokenGenerator(api),0);
  assert.deepEqual(assigned,[MODULE+":librarian"]);
  assert.equal(registered,1);
  assert.equal(await configureGeneratedActor(b,api),false);
  assert.equal(await configureGeneratedActor(c,api),false);
  assert.equal(registerLibraryProfiles(null),false);
  delete globalThis.game;
});
test("manifest loads bridge and existing importer paths opt in",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const m=JSON.parse(read("module.json"));
  assert(m.esmodules.includes("scripts/token-generator.mjs"));
  assert(m.relationships.recommends.some(r=>r.id===GENERATOR));
  assert(!m.relationships.requires?.some(r=>r.id===GENERATOR));
  assert(read("scripts/import.js").includes("configureGeneratedActor?.(actor)"));
  assert(read("scripts/second-floor.js").includes("configureGeneratedActor?.(actor)"));
});
