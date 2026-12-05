import json
from pathlib import Path
verbs=['prepare','review','submit','verify','approve','schedule','notify','record','update','complete','audit','balance','calibrate','certify','circulate','configure','correlate','diagnose','digitize','enforce','filter','flag','generate','import','isolate','map','migrate','optimize','proofread','queue','reconcile','reopen','replicate','sanitize','sequence','standardize','triage','version','encrypt','visualize']
objects=['sales report','stock record','safety checklist','briefing note','delivery document','request log','promotional poster','cash sheet','training form','maintenance request','audit trail','system configuration','incident record','equipment record','task list','diagnostic report','policy requirement','priority alert','monthly dashboard','reference dataset']
actors=['DM','BM','ABM','MP','manager','supervisor','administrator','cashier','sales assistant','inventory team','safety team','maintenance team','supplier','customer service team','training coordinator','finance team','operations team','store team','approver','request owner']
times=['today','tomorrow','before 9 AM','by 12 PM','by 6 PM','before opening','after closing','after approval','before submission','every Monday','every Friday','weekly','monthly','during the store visit','after delivery','before dispatch','when ready','within one working day','before the deadline','after verification']
domains=['sales','inventory','safety','administration','operations','training','compliance','finance','communication','maintenance','customer service','supplier management','merchandising','reporting','scheduling','document control','store opening','store closing','delivery','quality']
data={'schemaVersion':1,'release':'v31','description':'Forty input batches for only Action verbs, Built-in examples, and Learned plans.','phases':[]}
for batch in range(1,41):
 a=[];e=[];p=[]
 for i in range(100):
  verb=verbs[(i*7+batch)%len(verbs)];obj=objects[(i*9+batch)%len(objects)];actor=actors[(i*11+batch)%len(actors)];tm=times[(i*13+batch)%len(times)];domain=domains[(i*17+batch)%len(domains)]
  a.append({'id':f'b{batch}-verb-{i+1:03d}','batch':batch,'type':'action_verb','verb':verb,'language':'en','domain':domain,'objectHint':obj})
  condition=['if discrepancies are found','when approval is granted','unless cancelled','after the preceding task','before the deadline'][i%5]
  e.append({'id':f'b{batch}-example-{i+1:03d}','batch':batch,'type':'built_in_example','input':f'{actor} must {verb} the {obj} {tm} {condition}.','expected':{'actor':actor,'action':verb,'object':obj,'time':tm,'condition':condition,'domain':domain},'language':'en'})
  v2=verbs[(i*3+batch+19)%len(verbs)];v3=verbs[(i*5+batch+29)%len(verbs)]
  p.append({'id':f'b{batch}-plan-{i+1:03d}','batch':batch,'type':'learned_plan','title':f'{obj.title()} plan {batch}-{i+1}','domain':domain,'actor':actor,'outcome':f'{obj.title()} completed and verified','steps':[f'{verb.title()} the {obj}',f'{v2.title()} related evidence',f'{v3.title()} the completion record'],'completionCriteria':[f'{obj.title()} passes validation','Approval is recorded when required','Completion has an owner and timestamp'],'source':'preloaded_knowledge_input'})
 data['phases'].append({'phase':batch,'name':f'Knowledge input batch {batch}','purpose':'Adds records only to Action verbs, Built-in examples, and Learned plans.','actionVerbs':a,'builtInExamples':e,'learnedPlans':p,'counts':{'actionVerbs':100,'builtInExamples':100,'learnedPlans':100,'total':300}})
data['totals']={'batches':40,'actionVerbs':4000,'builtInExamples':4000,'learnedPlans':4000,'allKnowledge':12000}
Path('/mnt/data/nemu-knowledge-input-40-batches.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
