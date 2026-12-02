import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {buildPerspectiveJournal,importPlayerPerspectives} from "../scripts/player-perspectives.mjs";
const M = "library-thousandfold";
const catalog = JSON.parse(readFileSync(new URL("../data/journals/second-floor-perspectives.json",import.meta.url),"utf8"));
test("all ten titled player perspective WebPs match source checksums",()=>{
  assert.equal(catalog.length,10);
  assert.equal(new Set(catalog.map(x=>x.title)).size,10);
  assert.equal(new Set(catalog.map(x=>x.file)).size,10);
  for(const item of catalog){
    const bytes=readFileSync(new URL("../"+item.file,import.meta.url));
    assert.equal(bytes.toString("ascii",0,4),"RIFF");
    assert.equal(bytes.toString("ascii",8,12),"WEBP");
    assert.equal(createHash("sha256").update(bytes).digest("hex"),item.sha256,item.file);
  }
  const j=buildPerspectiveJournal(catalog);
  assert.equal(j.ownership.default,0);
  assert.equal(j.pages.length,10);
  for(let i=0;i<10;i++){
    const p=j.pages[i];
    assert.equal(p.name,catalog[i].title);
    assert.equal(p.type,"image");
    assert.equal(p.src,"modules/"+M+"/"+catalog[i].file);
    assert.equal(p.ownership.default,-1);
    assert(!p.text);
  }
});
test("import is GM-only, idempotent, and preserves existing pages",async()=>{
  const journals=[];let created=0;
  globalThis.game={user:{isGM:false},journal:journals};
  globalThis.ui={notifications:{info(){}}};
  globalThis.fetch=async()=>({ok:true,json:async()=>catalog});
  globalThis.JournalEntry={async create(data){created++;const doc={...data,getFlag:(m,k)=>data.flags[m][k]};journals.push(doc);return doc;}};
  await assert.rejects(importPlayerPerspectives(),/Only the GM/);
  game.user.isGM=true;
  const [j,k]=await Promise.all([importPlayerPerspectives(),importPlayerPerspectives()]);
  assert.equal(j,k);assert.equal(created,1);
  j.pages[0].name="GM edited title";
  assert.equal(await importPlayerPerspectives(),j);
  assert.equal(j.pages[0].name,"GM edited title");
  assert.equal(created,1);
});
