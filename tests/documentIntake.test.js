const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./helpers/loadTypeScript.cjs');
const { hookHarness } = require('./helpers/hookHarness.cjs');
const { priceSelection } = loader()('features/pro-services/documentIntake.ts');
const application = { fullName: 'Compte Test', phone: '0000000000', vehicleDescription: 'Demo', plate: 'TEST',
  description: '', documents: ['b','a'], documentVehicleType: 'moto' };
const policy = { version: 'v1', dossierRateBps: 1000, creditRateBps: 2000, taxRateBps: 1600, prices: [
  { vehicle: 'moto', code: 'a', amountMinor: 4000, pieces: ['Identité'] },
  { vehicle: 'moto', code: 'b', amountMinor: 6000, pieces: ['Identité','Photo'] },
] };
const layout = { ServiceLayout: 'Layout', ServiceButton: 'Button', s: {} };
const mocks = hooks => ({
  './DocumentIdentityStep': { DocumentIdentityStep: 'Identity' },
  './DocumentBasket': {}, './DocumentGarage': {}, './DocumentEstimateReview': { DocumentEstimateReview: 'Estimate' },
  react: hooks.react, '@expo/vector-icons': { Ionicons: 'Icon' }, './ServiceLayout': layout,
  '@/features/pro-services/ServiceLayout': layout, './DocumentSupportLink': { DocumentSupportLink: 'Help' },
  'react-native': { Text: 'Text', TextInput: 'Input', View: 'View', Image: 'Image', TouchableOpacity: 'Press',
    Keyboard: { dismiss() {} }, BackHandler: { addEventListener: () => ({ remove() {} }) } },
});
const nodes = n => n == null || typeof n === 'boolean' ? [] : Array.isArray(n) ? n.flatMap(nodes)
  : [n, ...nodes(n.props?.children), ...nodes(n.props?.footer)];
const flush = () => new Promise(resolve => setImmediate(resolve));

test('frozen lines, applicable vehicle, integer fees and one photo per unique requirement', () => {
  const { pieces, fees, total } = priceSelection(policy,application);
  assert.deepEqual({pieces,fees,total},{pieces:['Identité','Photo'],fees:3480,total:13480});
  assert.equal(priceSelection(policy,{...application, documentVehicleType:'taxi'}), null);
  assert.equal(priceSelection(policy,{...application, documents:['x']}), null);
});

test('invalid published prices, charges and requirements cannot be signed', () => {
  const [a,b] = policy.prices;
  for (const patch of [{prices:undefined},{prices:[null]}, {creditRateBps:undefined},
    {taxRateBps:-1}, {dossierRateBps:10001}, {creditRateBps:1.1}, {prices:[a,b,a]},
    {prices:[a,{...b,pieces:[null]}]}, {prices:[a,{...b,pieces:[]}]},
    {prices:[a,{...b,pieces:Array.from({length:10},(_,i)=>'Pièce '+i)}]},
    ...[NaN, Infinity, '6000', -1, 0, 1.5, 900000000].map(amountMinor=>({prices:[a,{...b,amountMinor}]}))]) {
    assert.equal(priceSelection({...policy,...patch},application),null);
  }
  assert.equal(priceSelection(policy,{...application,documents:['a','a']}),null);
  const priced = amountMinor => priceSelection({...policy,prices:[{...a,amountMinor}],
    creditRateBps:0, dossierRateBps:0}, {...application,documents:['a']});
  assert.equal(priced(11),null);
  assert.equal(priced(12).total,12);
  assert.equal(priced(1000000000).total,1000000000);
});

test('fresh document wizard mentions the cancelled case and opens it only on explicit tap', () => {
  const hooks=hookHarness(), routes=[];
  const c={form:{...application,documents:[]},step:0,errors:{},locked:false};
  const {ServiceRequestForm}=loader({...mocks(hooks),
    'expo-router':{router:{push:path=>routes.push(path), replace:()=>assert.fail('unexpected redirect')}},
    './ServiceForm.styles':{f:{}}, './ServiceFormFields':{}, './ServiceFormReview':{},
    './DocumentSelectionStep':{}, './DocumentVehicleStep':{DocumentVehicleStep:'Vehicle'},
    './useProServiceForm':{useProServiceForm:()=>c}, './useDocumentReview':{useDocumentReview:()=>({reviewed:false})},
  })('features/pro-services/ServiceRequestForm.tsx');
  const render=()=>nodes(hooks.render(()=>ServiceRequestForm({active:true,
    cancelledRequest:{id:'cancelled',createdAt:'2026-12-12T10:00:00Z'},
    offering:{code:'documents',availability:'open',intake:policy,documentOptions:[]}})));
  const first=render();
  assert.ok(first.some(n=>n.type==='Vehicle'));
  assert.ok(first.some(n=>typeof n==='string' && n.includes('reste annulée')));
  assert.deepEqual(routes,[]);
  first.find(n=>n.props?.accessibilityLabel==='Voir ma demande annulée').props.onPress();
  assert.deepEqual(routes,['/services/cancelled']);
  c.step=1;
  assert.equal(render().some(n=>n.props?.accessibilityLabel==='Voir ma demande annulée'),false);
  hooks.unmount();
});

test('only a development bundle using a local API may run a trial', () => {
  const allowed = (url,dev) => loader({'@/config/env':{API_BASE_URL:url}}, {dev})('features/pro-services/documentDraft.ts').canTryDocumentSignature();
  for (const host of ['localhost','127.0.0.1','[::1]','10.0.2.2','192.168.1.10','172.16.0.1','172.31.255.254']) {
    const base = 'http://'+host+':5200/api/v1';
    assert.equal(allowed(base,true),true);
    assert.equal(allowed(base,false),false);
  }
  for (const base of ['', undefined,'file://localhost/x','https://example.org','http://localhost.example.org',
    'http://10.0.2.2.example.org','https://example.org@127.0.0.1','http://172.32.11.1','http://192.168.0.555'])
    assert.equal(allowed(base,true),false);
});

test('draft pieces are indicative, deduplicated and selected without the original financed documents', () => {
  const {suggestedPieces} = loader()('features/pro-services/documentDraft.ts');
  const {intakeApplication} = loader()('features/pro-services/documentIntake.ts');
  const selected = intakeApplication({...application,documents:['nouveau-permis','assurance-auto','mutation']},['nouveau-permis']);
  assert.deepEqual(suggestedPieces(selected.documents),['Pièce d’identité','Carte rose','Acte de cession']);
  assert.deepEqual(suggestedPieces(['renouvellement-permis','nouveau-permis']),['Pièce d’identité','Permis actuel','Photo d’identité']);
  assert.deepEqual(suggestedPieces([]),[]);
});

test('new and edited documents only ask for identity and contact consent, including on local builds', () => {
  for (const mode of [undefined,'full','renewal','add_documents']) {
    const hooks = hookHarness(), calls = [];
    const add = mode==='add_documents';
    const c = {autosave:{files:{current:new Map()}},form:application, fixedDocuments:add?['b']:[], additionsOnly:add, continuation:add||mode==='renewal',
      consent:false, step:add?1:2, errors:{}, submit:proof=>calls.push(proof)};
    const pages = {reviewed:false};
    const { ServiceRequestForm }=loader({...mocks(hooks),
      '@/config/env':{API_BASE_URL:'http://10.0.2.2:5200/api/v1'},
      'expo-router':{router:{replace:()=>assert.fail('No remote dossier expected')}},
      './ServiceForm.styles':{f:{}},'./ServiceFormFields':{},'./ServiceFormReview':{ServiceFormReview:'Review'},
      './DocumentSelectionStep':{},'./DocumentVehicleStep':{},'./SignedDocumentRequest':{SignedDocumentRequest:'Signing'},
      './useProServiceForm':{useProServiceForm:()=>c},'./useDocumentReview':{useDocumentReview:()=>pages},
    }, {dev:true})('features/pro-services/ServiceRequestForm.tsx');
    const render = (active=true,intake) => hooks.render(()=>ServiceRequestForm({
      active,existing:mode?{id:'source',updatedAt:'revision',editMode:mode}:undefined,
      offering:{code:'documents',availability:'open',intake,documentOptions:[]},
    }));
    const trial = tree=>nodes(tree).find(n=>n.props?.title==='Tester le contrat et les pièces');
    assert.equal(trial(render()),undefined);
    pages.reviewed = true;
    const action = tree => nodes(tree).find(n => n.type === 'Button').props;
    for (const publication of [undefined,policy]) {
      const view = render(true, publication);
      assert.equal(trial(view), undefined);
      assert.equal(nodes(view).some(n=>n.type==='Signing'),false);
      assert.equal(nodes(view).find(n=>n.type==='Review').props.callback,true);
      assert.equal(action(view).disabled,true);
      const identity = nodes(view).find(n=>n.type==='Identity');
      assert.equal(identity.props.caseId, mode ? 'source' : undefined);
      identity.props.onChange({source:'kyc'});
      assert.equal(action(render(true,publication)).disabled,true);
      c.consent=true;
      assert.equal(action(render(false,publication)).disabled,true);
      assert.equal(action(render(true,publication)).disabled,false);
      action(render(true,publication)).onPress();
      assert.deepEqual(calls.pop(),{source:'kyc'});
      c.consent=false;
      identity.props.onChange();
    }
    c.uncertain=true; c.locked=true;
    assert.equal(trial(render()),undefined);
    assert.ok(nodes(render()).some(n=>n.props?.title==='Vérifier mon envoi'));
    hooks.unmount();
  }
});

test('a full revision of an existing signed contract still requires signing and routes only when active', () => {
  const hooks = hookHarness(), routes = [];
  const c = { form: application, consent: false, step:2, errors:{}, goTo: () => {}, submit: () => routes.push('legacy') };
  const { ServiceRequestForm } = loader({ ...mocks(hooks),
    'expo-router': { router: { replace: path => routes.push(path) } },
    './DocumentBasket': {}, './ServiceForm.styles': { f:{} }, './ServiceFormFields':{}, './ServiceFormReview':{ServiceFormReview:'Review'},
    './DocumentSelectionStep':{}, './DocumentVehicleStep':{}, './SignedDocumentRequest':{SignedDocumentRequest:'Signing'},
    './useProServiceForm':{ useProServiceForm:()=>c }, './useDocumentReview':{useDocumentReview:()=>({reviewed:true})},
  })('features/pro-services/ServiceRequestForm.tsx');
  const render = (active=true,existing,enabled=true) => hooks.render(()=>ServiceRequestForm({active,existing,
    offering:{code:'documents',availability:'open',intake:enabled ? policy : undefined,documentOptions:[]}}));
  const existing = {id:'source',updatedAt:'revision-date',editMode:'full',quote:{intake:{}}};
  const step = render(true, existing);
  assert.equal(step.type,'Signing');
  assert.equal(step.props.consent, false);
  assert.deepEqual(step.props.steps, ['Véhicule', 'Documents', 'Dossier', 'Signature']);
  assert.equal(step.props.policy, policy);
  assert.deepEqual(step.props.revision,{id:'source',expectedUpdatedAt:'revision-date',mode:'full'});
  assert.deepEqual(step.props.application,application);
  step.props.onSaved('new');
  render(false,existing);
  assert.deepEqual(routes,[]);
  render(true,existing); render(true,existing);
  assert.deepEqual(routes,['/services/new']);
  hooks.unmount();
});

for (const scenario of ['create', 'edit', 'stale edit', 'competing supplement', 'local trial', 'quick trial'])
test(scenario + ' keeps photos and signature bound to the reviewed request or returns to its current dossier', async () => {
  const quick = scenario === 'quick trial';
  const local = scenario === 'local trial' || quick;
  const revision = scenario === 'create' || local ? undefined : {
    id:'case', mode:scenario === 'competing supplement' ? 'add_documents' : 'full', expectedUpdatedAt:'revision-date',
  };
  const hooks = hookHarness(), saved = [], calls = [], removed = [], routes = [];
  const digest = 'b'.repeat(64);
  let serial = 0;
  const { SignedDocumentRequest } = loader({ ...mocks(hooks), '@/config/env':{API_BASE_URL:'http://10.0.2.2:5200/api/v1'}, 'expo-router':{router:{replace:path=>routes.push(path)}},
    './model':{proError:()=> 'Erreur'},
    'expo-image-picker':{ launchImageLibraryAsync:async()=>({assets:[{uri:'original',width:800,height:600}]}) },
    'expo-image':{Image:{loadAsync:async()=>({width:800,height:600,release(){}})}},
    'expo-file-system/legacy':{deleteAsync:async uri=>removed.push(uri),getInfoAsync:async()=>({exists:true,size:5000})},
    'expo-modules-core': { Platform: { OS: 'ios' }, requireOptionalNativeModule: () => true },
    'expo-image-manipulator':{SaveFormat:{JPEG:'jpeg'},ImageManipulator:{manipulate:()=>({
      release(){}, renderAsync:async()=>({release(){},saveAsync:async()=>({uri:'cache-'+(++serial)})}) })}},
    '@/store/api/proServicesApi':{
      usePreviewIntakeMutation:()=>[body=>({unwrap:async()=>{
        calls.push(body);
        if (scenario === 'competing supplement')
          throw { status:409, data:{code:'DOCUMENT_REQUEST_ALREADY_EXISTS',existingCaseId:'linked'} };
        return {sections:[{title:'Test',body:'Texte à signer'}],digest,requiredPieces:['Identité','Photo']};
      }})],
      useSignIntakeMutation:()=>[form=>({unwrap:async()=>{
        assert.equal(form.getAll('files').length,2);
        calls.push(JSON.parse(form.get('data')));
        if (scenario === 'stale edit') throw { status:409, data:{code:'DOCUMENT_REQUEST_CHANGED'} };
        if (calls.length===2) throw new Error('Timeout');
        return {id:'signed'};
      }})],
    },
  }, {dev:local})('features/pro-services/SignedDocumentRequest.tsx');
  const trial = {options:[], additionsOnly:false, onComplete:()=>routes.push('test done')};
  const props = local ? { trial, application:{...application, documents:['nouveau-permis']} }
    : {policy,revision,application,onSaved:id=>saved.push(id)};
  const steps = ['Véhicule','Documents','Dossier','Signature'];
  let consent = false;
  const render = ()=>nodes(hooks.render(()=>SignedDocumentRequest({active:true, steps, open:true, consent, ...props})));
  const button = (title,i=0)=>render().filter(n=>n.props?.title===title)[i].props;
  const input = (label,value)=>render().find(n=>n.props?.accessibilityLabel===label).props.onChangeText(value);
  const progress = () => render().find(n => n.props?.steps === steps).props.step;
  const expand = label => render().find(n => n.props?.accessibilityLabel === label).props.onPress();
  assert.equal(progress(), 2);
  if (local) {
    assert.equal(render().filter(n => n.type === 'Input').length, 0);
    if (!quick) {
      expand('Identité');
      assert.equal(render().find(n=>n.props?.accessibilityLabel==='Date de naissance').props.value,'01/01/2000');
      assert.equal(render().find(n=>n.props?.accessibilityLabel==='Précisez la pièce d’identité').props.value,'Spécimen');
    }
  } else assert.equal(render().find(n=>n.props?.accessibilityLabel==='Date de naissance').props.value,'');
  if (!quick) {
    const fields = render().filter(n=>n.type==='Input');
    assert.equal(fields.some(n=>/Numéro de la pièce/.test(n.props.accessibilityLabel)),false);
    ['01/01/2000','Test','Test address'].forEach((value,i)=>fields[i].props.onChangeText(value));
    render().find(n=>n.props?.accessibilityRole==='radio'&&n.props.children.props.children==='Passeport').props.onPress();
    expand('Véhicule');
    input('N° de châssis','TEST');
    for(const value of ['privé','lingala'])
      render().find(n=>n.props?.accessibilityRole==='radio'&&n.props.children.props.children===value).props.onPress();
    assert.equal(progress(), 2);
  }
  button('Galerie').onPress(); await flush();
  const readLabel = local ? 'Lire le projet de contrat' : 'Lire mon contrat';
  assert.equal(button(readLabel).disabled,true);
  await button(readLabel).onPress();
  assert.equal(calls.length,0);
  assert.equal(render().filter(n => n.props?.title === 'Galerie').length, 1);
  const thumbnail = () => render().find(n => n.props?.accessibilityLabel?.startsWith('Modifier la photo')).props;
  thumbnail().onPress();
  assert.equal(render().filter(n => n.props?.title === 'Galerie').length, 2);
  thumbnail().onPress();
  button('Galerie').onPress(); await flush();
  if (!local) {
    assert.equal(button(readLabel).disabled,true);
    await button(readLabel).onPress();
    assert.equal(calls.length, 0);
    consent = true;
  }
  assert.equal(button(readLabel).disabled,false);
  await button(readLabel).onPress();
  if (scenario === 'competing supplement') {
    button('Voir le dossier à jour').onPress();
    assert.deepEqual(routes,['/services/linked']);
    assert.equal(calls.length,1);
    assert.deepEqual(saved,[]);
    hooks.unmount();
    return;
  }
  if (local) {
    assert.ok(render().includes('Signature de test · sans engagement'));
    const preview = render().find(n=>n.type==='Estimate');
    assert.equal(preview.props.profile.language,quick?'français':'lingala');
    assert.equal(progress(), 3);
    if (quick) {
      assert.equal(preview.props.profile.identityType,'Spécimen');
      assert.ok(render().filter(n=>n.type==='Input').every(n=>n.props.value===''));
      input('Nom complet du signataire','Compte Test');
      button('Vérifier les pièces').onPress();
      assert.equal(button(readLabel).disabled,false);
      await button(readLabel).onPress();
      assert.ok(render().filter(n=>n.type==='Input').every(n=>n.props.value===''));
    }
    assert.deepEqual(preview.props.documents,['nouveau-permis']);
    assert.equal(calls.length,0);
    assert.equal(render().some(n=>n.props?.title==='Signer et envoyer ma demande'),false);
  } else {
    assert.equal(progress(), 3);
    assert.ok(render().includes('Texte à signer'));
    assert.ok(render().some(n => n.props?.signing && n.props.offering.intake === policy));
  }
  const sign = ()=>button(local ? 'Simuler la signature' : revision ? 'Signer la modification' : 'Signer et envoyer ma demande');
  input('Nom complet du signataire','Autre');
  input('Mention Lu et approuvé','Lu et approuvé');
  assert.equal(sign().disabled,true);
  input('Nom complet du signataire','Compte Test');
  input('Mention Lu et approuvé','oui');
  assert.equal(sign().disabled,true);
  input('Mention Lu et approuvé','Lu et approuvé');
  assert.equal(sign().disabled,false);
  const submit = sign().onPress;
  await Promise.all([submit(),submit()]);
  if (local) {
    assert.deepEqual(calls,[]);
    assert.deepEqual(saved,[]);
    assert.deepEqual(routes,['test done']);
    hooks.unmount(); await flush();
    assert.deepEqual(removed.sort(),['cache-1','cache-2']);
    return;
  }
  assert.equal(calls.length,2);
  if (scenario === 'stale edit') {
    button('Voir le dossier à jour').onPress();
    assert.deepEqual(routes,['/services/case']);
    assert.deepEqual(saved,[]);
    hooks.unmount();
    return;
  }
  await button('Vérifier mon envoi').onPress();
  assert.deepEqual(calls[1],calls[2]);
  assert.deepEqual(calls[0].revision,revision);
  assert.equal('identityNumber' in calls[0].profile,false);
  assert.equal(calls[0].profile.identityType,'Passeport');
  assert.deepEqual(calls[1].revision,revision);
  assert.equal(calls[1].digest,digest);
  assert.equal(calls[1].submissionKey,calls[0].submissionKey);
  assert.deepEqual(calls[1].labels,['Identité','Photo']);
  assert.deepEqual(saved,['signed']);
  hooks.unmount(); await flush();
  assert.deepEqual(removed.sort(),['cache-1','cache-2']);
});

test('a proposed appointment offers both answers and a requested change waits for Zwanga', async () => {
  const hooks=hookHarness(), calls=[];
  const { DocumentAppointment }=loader({...mocks(hooks),'./model':{},
    '@/store/api/proServicesApi':{useRespondAppointmentMutation:()=>[arg=>({unwrap:async()=>calls.push(arg)}),{}]},
  })('features/pro-services/DocumentAppointment.tsx');
  const slot={id:'slot',state:'proposed',startsAt:'2099-01-01T09:00:00Z',address:'Test'};
  const item={id:'case',awaitingSignatures:true,quote:{intake:{appointment:slot}}};
  const render=()=>nodes(hooks.render(()=>DocumentAppointment({item,active:true}))).filter(n=>n.type==='Button');
  const confirm = render()[0].props.onPress;
  confirm(); confirm(); await flush();
  slot.state='confirmed';
  assert.equal(render().length,1);
  render()[0].props.onPress(); await flush();
  assert.deepEqual(calls.map(c=>[c.slotId,c.answer]),[['slot','confirmed'],['slot','reschedule']]);
  slot.state='reschedule';
  assert.equal(render().length,0);
  hooks.unmount();
});
