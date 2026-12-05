if(!globalThis.crypto)globalThis.crypto={randomUUID:()=>String(Date.now())};const store=new Map();globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};const {NemuClauseEngine}=await import('./nemu-clause-engine-phase3.js');const e=new NemuClauseEngine();const tests=[
 ['Prepare the report, verify the figures, and submit it tomorrow at 6 PM.',3],
 ['Esok semak stok, kira baki dan hantar laporan.',3],
 ['After the posters are displayed, confirm staff understanding.',1],
 ['Refer to the Daily Sales Record for context.',0]
];for(const [text,minimum] of tests){const r=e.parse(text);if(r.actions.length<minimum)throw Error(`${text}: expected ${minimum}, got ${r.actions.length}`);console.log(JSON.stringify({text,actions:r.actions,dependencies:r.dependencies,comprehension:r.comprehension}))}
