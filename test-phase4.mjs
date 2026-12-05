if(!globalThis.crypto)globalThis.crypto={randomUUID:()=>String(Date.now())};const store=new Map();globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};const {NemuCoreferenceEngine}=await import('./nemu-coreference-phase4.js');const e=new NemuCoreferenceEngine();const cases=[
 ['ABM must print both posters. Then display them in the RA area.', 'posters'],
 ['Prepare the report. Review it before submission.', 'report'],
 ['Sediakan laporan stok. Semak laporan tersebut sebelum hantar.', 'laporan stok']
];for(const [text,expected] of cases){const r=e.resolve(text);if(!r.resolvedText.toLowerCase().includes(expected))throw Error(`Missing ${expected}: ${r.resolvedText}`);console.log(JSON.stringify({text,resolved:r.resolvedText,links:r.coreferenceLinks,unresolved:r.unresolvedReferences}))}
