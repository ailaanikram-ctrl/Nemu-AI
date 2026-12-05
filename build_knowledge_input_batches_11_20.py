import json
from pathlib import Path
src=Path('/mnt/data/nemu-knowledge-input-10-batches.json')
data=json.loads(src.read_text())
verbs=['assemble','review','submit','coordinate','reconcile','archive','escalate','distribute','inspect','finalize','prepare','verify','approve','schedule','notify','document','monitor','allocate','organize','close','open','update','transfer','receive','dispatch','calculate','summarize','investigate','resolve','report','display','print','file','attach','upload','download','record','count','label','store','clean','maintain','replace','repair','test','activate','deactivate','confirm','assign','complete']
objects=['daily sales report','stock variance record','safety inspection checklist','staff briefing note','supplier delivery document','customer request log','promotional poster','cash reconciliation sheet','training attendance form','maintenance request','inventory transfer note','opening checklist','closing checklist','incident report','approval request','monthly performance summary','equipment inspection record','delivery schedule','price label update','compliance evidence']
actors=['DM','BM','ABM','MP','manager','supervisor','administrator','cashier','sales assistant','inventory team','safety team','maintenance team','supplier','customer service team','training coordinator','finance team','operations team','store team','approver','request owner']
times=['today','tomorrow','before 9 AM','by 12 PM','by 6 PM','before opening','after closing','after approval','before submission','every Monday','every Friday','weekly','monthly','during the store visit','after delivery','before dispatch','when the document is ready','within one working day','before the deadline','after verification']
domains=['sales','inventory','safety','administration','operations','training','compliance','finance','communication','maintenance','customer service','supplier management','merchandising','reporting','scheduling','document control','store opening','store closing','delivery','quality']
existing=data['phases']
for batch in range(11,21):
    av=[]; ex=[]; plans=[]
    for i in range(100):
        verb=verbs[(i+batch*3)%len(verbs)]; domain=domains[(i*7+batch)%len(domains)]
        av.append({'id':f'b{batch}-verb-{i+1:03d}','batch':batch,'type':'action_verb','verb':verb,'language':'en','domain':domain,'objectHint':objects[(i*5+batch)%len(objects)],'priority':['low','normal','high'][i%3]})
        actor=actors[(i*3+batch)%len(actors)]; obj=objects[(i*11+batch)%len(objects)]; tm=times[(i*13+batch)%len(times)]
        ex.append({'id':f'b{batch}-example-{i+1:03d}','batch':batch,'type':'built_in_example','input':f'{actor} must {verb} the {obj} {tm}.','expected':{'actor':actor,'action':verb,'object':obj,'time':tm,'domain':domain},'language':'en','pattern':['direct','sequenced','time-bound','role-bound'][i%4]})
        v2=verbs[(i+batch*5+9)%len(verbs)]
        plans.append({'id':f'b{batch}-plan-{i+1:03d}','batch':batch,'type':'learned_plan','title':f'{obj.title()} plan {batch}-{i+1}','domain':domain,'actor':actor,'outcome':f'{obj.title()} completed, checked, and ready for use','steps':[f'{verb.title()} the {obj}',f'{v2.title()} supporting details',f'Confirm the {obj} is complete'],'completionCriteria':[f'{obj.title()} is available',f'{obj.title()} has been verified',f'Responsible actor confirms completion'],'source':'preloaded_knowledge_input'})
    existing.append({'phase':batch,'name':f'Knowledge input batch {batch}','purpose':'Adds records only to Action verbs, Built-in examples, and Learned plans.','actionVerbs':av,'builtInExamples':ex,'learnedPlans':plans,'counts':{'actionVerbs':100,'builtInExamples':100,'learnedPlans':100,'total':300}})
data['description']='Twenty input batches for only three Nemu Knowledge counters: Action verbs, Built-in examples, and Learned plans.'
data['totals']={'batches':20,'actionVerbs':2000,'builtInExamples':2000,'learnedPlans':2000,'allKnowledge':6000}
data['release']='v29'
Path('/mnt/data/nemu-knowledge-input-20-batches.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
