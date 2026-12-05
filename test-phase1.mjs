import {NemuLanguageEngine as N} from './nemu-language-engine-phase1.js';
const cases=[
 ['Prepare the sales report tomorrow at 9 AM for BM and ABM.','ms'],
 ['Esok jam 9 pagi semak stok dan hantar laporan kepada BM.','en'],
 ['Submit KPI update RM1,250 at 6 PM.','ms']
];
for(const [text,target] of cases){const r=N.analyze(text,{targetLanguage:target});if(!r.language||!r.context||!r.quality)throw Error('invalid result');console.log(JSON.stringify(r));}
