// Production-only integration suite. Run from repo root. No persistent browser profiles.
import {chromium} from 'playwright-core';
import crypto from 'node:crypto';
import fs from 'node:fs';
import {initializeApp,cert} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';

const check=(condition,label)=>{if(!condition) throw Error(label)};
const projectId='microcuotas-dev', site='https://app.microcuotas.com.ar';
const json=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const aliases=json('.firebaserc').projects, key=json('dev-key.json');
check(process.argv[2]==='--production-qa' && !process.env.FIRESTORE_EMULATOR_HOST &&
  !process.env.FIREBASE_AUTH_EMULATOR_HOST && aliases.default===projectId &&
  aliases.prod===projectId && key.project_id===projectId && !process.env.DEBUG,'QA guard');
const app=initializeApp({credential:cert(key),projectId});
const db=getFirestore(app), auth=getAuth(app);
const prefix='qa'+crypto.randomBytes(9).toString('hex');
const manual=prefix+'@example.invalid', reason='QA '+prefix;
const dir='artifacts/qa/'+prefix;
fs.mkdirSync(dir,{recursive:true});
const accounts=[], created=[], indices=new Set();
const params=db.doc('config/simulationParams');
const ids=[0,1,2].map(n=>prefix+n);
const byEmail=()=>db.collection('blockedContacts').where('email','==',manual).get();
let browser, baseline;
let phase='setup';
function step(s){phase=s; console.log('TEST',s)}
async function account(role){
  const uid=prefix+role, ref=db.doc('users/'+uid);
  const email=uid+'@example.invalid', password=crypto.randomBytes(32).toString('base64url')+'!3aZ';
  check(!(await ref.get()).exists,'existing profile');
  await auth.createUser({uid,email,password});
  accounts.push({uid,ref});
  await ref.create({uid,role,qaMarker:prefix});
  return {email,password};
}
async function seed(){
  const data=ids.map((id,i)=>({
    nombre:id,apellido:'Prueba QA',nombreCompleto:id+' Prueba QA',
    cuil:'99'+crypto.randomInt(100000000,999999999),
    telefono:'00'+crypto.randomInt(10000000,99999999),email:id+'@example.invalid',
    fechaNacimiento:'1990-01-01',estado:'pendiente',tipoPrestamo:'personal',
    monto:50000,cuotas:3,qaMarker:prefix,timestamp:Timestamp.now()
  }));
  const items=[['email',manual],...data.flatMap(r=>[['nombre',r.nombreCompleto.toLowerCase()],['email',r.email],['cuil',r.cuil],['telefono',r.telefono]])];
  check((await byEmail()).empty,'existing manual');
  await Promise.all(items.map(async ([type,value])=>{
    const hash=type+'_'+crypto.createHash('sha256').update(type+':'+value).digest('hex');
    indices.add(hash);
    const [existing,block,claim]=await Promise.all([
      db.collection('clientes').where(type==='nombre'?'nombreCompleto':type,'==',value).limit(1).get(),
      db.doc('blockedIdentifiers/'+hash).get(),db.doc('identityClaims/'+hash).get()]);
    check(existing.empty && !block.exists && !claim.exists,'identifier collision');
  }));
  check(indices.size===13,'duplicate');
  for(const [i,id] of ids.entries()){
    check(!(await db.doc('blockedContacts/report_'+id).get()).exists,'existing block');
    const ref=db.doc('clientes/'+id);
    await ref.create(data[i]);
    created.push(ref);
  }
}
async function cleanup(){
  const batch=db.batch(), refs=[], contacts=[];
  for(const ref of created){
    const row=await ref.get();
    check(row.data()?.qaMarker===prefix && row.data().email===ref.id+'@example.invalid','unexpected application');
    batch.delete(ref,{lastUpdateTime:row.updateTime});refs.push(ref);
    const block=await db.doc('blockedContacts/report_'+ref.id).get();
    if(block.exists){
      const b=block.data();
      check(b.source==='report' && b.solicitudId===ref.id && b.reason===reason,'unexpected block');
      contacts.push(block);
    }
  }
  for(const block of (await byEmail()).docs){
    const b=block.data();
    check(b.source==='admin' && b.updatedBy===prefix+'admin' && b.reason.startsWith(reason),'unexpected contact');
    contacts.push(block);
  }
  const own=contacts.map(c=>c.id);
  for(const block of contacts){
    batch.delete(block.ref,{lastUpdateTime:block.updateTime});refs.push(block.ref);
    for(const id of block.data().identifierIds||[]) {
      check(indices.has(id),'unexpected identifier');
      const index=await db.doc('blockedIdentifiers/'+id).get();
      if(index.exists){
        check(index.data().contactIds.every(x=>own.includes(x)),'shared index');
        batch.delete(index.ref,{lastUpdateTime:index.updateTime});refs.push(index.ref);
      }
    }
  }
  await batch.commit();
  const remaining=await Promise.all([...refs,...Array.from(indices,id=>db.doc('blockedIdentifiers/'+id))].map(ref=>ref.get()));
  check(remaining.every(x=>!x.exists),'leftover');
  console.log('PASS cleanup applications, contacts and indices. Audit retained');
}
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const shot=async(p,name)=>p.screenshot({path:dir+'/'+name+'.png',animations:'disabled',mask:[p.locator('thead select')]});
const widths=async(p,name)=>{
  const sizes=await p.evaluate(()=>[window.innerWidth,document.documentElement.scrollWidth]);
  console.log('WIDTH',name,...sizes);
};
const row=(p,id)=>p.locator('tbody tr').filter({hasText:id});
const visible=async l=>l.waitFor({state:'visible'});
async function run(role){
  const login=await account(role);
  const context=await browser.newContext({timezoneId:'America/Argentina/Buenos_Aires',viewport:{width:1600,height:940},locale:'es-AR'});
  try{
    const p=await context.newPage();
    p.setDefaultTimeout(18000);
    let intent='',success=false;
    p.on('dialog',async d=>{
      const msg=d.message();
      if(intent==='block' && d.type()==='prompt' && msg.startsWith('Indique el motivo')) return d.accept(reason);
      if(intent==='block' && d.type()==='confirm' && msg.startsWith('¿Bloquear ')) return d.accept();
      if(intent==='revoke' && d.type()==='confirm' && msg.startsWith('¿Revocar')) return d.accept();
      if(d.type()==='alert' && msg.startsWith('Bloqueos nuevos:')) success=true;
      return d.dismiss();
    });
    step(role+' login');
    await p.goto(site+'/login');
    await p.getByPlaceholder('Correo electrónico').fill(login.email);
    await p.getByPlaceholder('Contraseña').fill(login.password);
    await button(p,'Ingresar').click();
    await p.waitForURL(site+'/report');
    await visible(p.getByText('Nueva herramienta de Reportes'));

    step(role+' report filter');
    const field=p.locator('.search__input');
    await field.fill(prefix);
    await visible(row(p,ids[0]));
    const all=p.locator('tbody tr');
    await p.waitForFunction(marker=>{
      const rows=Array.from(document.querySelectorAll('tbody tr'));
      return rows.length===3 && rows.every(r=>r.innerText.includes(marker));
    },prefix);
    const privateLinks=p.locator('a[href="/options"], a[href="/blocked-contacts"]');
    check(await privateLinks.count()===(role==='admin'?2:0),'navigation rights');
    step(role+' date filter');
    const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Argentina/Buenos_Aires'}).format(new Date());
    const dates=p.locator('.filter__container input[type=date]');
    for(const f of await dates.all()) await f.fill(day);
    await button(p,'Buscar').click();
    await p.locator('.global-loading-overlay').waitFor({state:'hidden'});
    await p.getByText('La base de datos se está actualizando',{exact:false}).waitFor({state:'hidden'});
    check(await row(p,prefix).count()===3,'date filter');
    console.log('PASS date filter',role,day);
    await widths(p,role+' report');
    await shot(p,role+'-report');
    step(role+' CSV');
    check(await all.count()===3 && (await all.allTextContents()).every(x=>x.includes(prefix)),'unsafe export');
    const download=p.waitForEvent('download');
    await button(p,'Exportar a CSV').click();
    const file=await download;
    const csv=fs.readFileSync(await file.path(),'utf8').trim().split(/\r?\n/);
    check(csv.length===4 && ids.every(id=>csv.slice(1).some(l=>l.includes(id))) && csv[0].includes('cuil'),'csv');
    check(csv.every(line=>line.split(',').length===16),'csv columns');
    console.log('PASS CSV three QA rows, 16 columns');
    await file.delete();
    const targets=role==='admin'?ids.slice(1):ids.slice(0,1);
    const target=row(p,targets[0]);
    step(role+' edit');
    await target.getByText('Pendiente',{exact:true}).click();
    await target.locator('select').selectOption('rechazada');
    await visible(target.getByText('Rechazada',{exact:true}));
    check((await db.doc('clientes/'+targets[0]).get()).data().estado==='rechazada','status persistence');
    step(role+' block');
    intent='block';
    if(role==='admin'){
      for(const id of targets) await row(p,id).getByRole('checkbox').check();
      await button(p,'Bloquear seleccionados (2)').click();
    }else await button(target,'Bloquear').click();
    for(const id of targets){
      await visible(button(row(p,id),'Bloqueada'));
      const r=(await db.doc('clientes/'+id).get()).data();
      check(r.qaMarker===prefix && r.blockedContactId==='report_'+id && r.blockReason===reason,'link');
      const b=(await db.doc('blockedContacts/report_'+id).get()).data();
      check(b.active && b.solicitudId===id && b.identifierIds.length===4 && b.eventAt && b.reason===reason,'report block');
    }
    check(success,'confirmation');
    intent='';
    console.log('PASS',role,'report status, block, dates and links');
    await p.setViewportSize({width:390,height:844});
    await widths(p,role+' report mobile');
    await shot(p,role+'-report-mobile');
    await p.setViewportSize({width:1600,height:940});
    if(role==='report'){
      for(const path of ['/blocked-contacts','/options']){
        step('report denied '+path);
        await p.goto(site+path);
        await p.waitForURL(site+'/login');
        await visible(button(p,'Ingresar'));
        check(!(await p.locator('.blocked-content, input[name=whatsappPhone]').count()),'private screen');
        console.log('PASS report denied',path);
      }
      return;
    }
    step('admin contacts');
    await p.goto(site+'/blocked-contacts');
    const search=p.getByPlaceholder('Escriba para filtrar contactos');
    await search.fill(prefix);
    await visible(row(p,ids[0]));
    check(await row(p,prefix).count()===3,'blocked rows');
    check((await row(p,prefix).allTextContents()).every(t=>t.includes(reason) && t.includes('desde Reportes')),'origin');
    await p.getByText('Agregar bloqueo',{exact:true}).click();
    const add=p.locator('form.blocked-form--add');
    const type=add.locator('select');
    for(const value of ['cuil','nombre','telefono','email']) await type.selectOption(value);
    await add.getByLabel('Correo electrónico',{exact:true}).fill(manual);
    await add.getByLabel('Motivo específico').fill(reason);
    await widths(p,'contacts');
    await shot(p,'admin-contacts');
    step('admin create manual');
    await button(add,'Guardar bloqueo').click();
    const mr=row(p,manual);
    await visible(button(mr,'Editar'));
    const original=(await byEmail()).docs[0].data();
    check(original.active && original.reason===reason && original.eventAt,'manual active');
    await search.fill(manual);
    await p.setViewportSize({width:390,height:844});
    await widths(p,'contacts mobile');
    await shot(p,'admin-contacts-mobile');
    step('admin edit manual');
    await button(mr,'Editar').click();
    await p.locator('input[name=reason]').fill(reason+' editado');
    await button(p,'Guardar cambios').click();
    await visible(mr.getByText(reason+' editado',{exact:true}));
    const edited=(await byEmail()).docs[0].data();
    check(edited.eventAt.isEqual(original.eventAt) && edited.updatedAt.toMillis()>original.updatedAt.toMillis(),'manual dates');
    step('admin revoke');
    intent='revoke';
    await button(mr,'Revocar bloqueo').click();
    await visible(button(mr,'Revocado'));
    check(!(await byEmail()).docs[0].data().active,'revoked');
    console.log('PASS admin contacts, dropdown, dates, reason and revocation');
    step('admin options');
    await p.goto(site+'/options');
    const phone=p.locator('input[name=whatsappPhone]');
    await visible(phone);
    for(const key of ['minCuotas','maxCuotas','minMonto','maxMonto','whatsappPhone']){
      const input=p.locator('input[name='+key+']');
      const value=await input.inputValue();
      check(value && (baseline.data()[key]===undefined || String(baseline.data()[key])===value),'config '+key);
    }
    await widths(p,'options mobile');
    await shot(p,'admin-options-mobile');
    await p.setViewportSize({width:1600,height:940});
    await widths(p,'options');
    await shot(p,'admin-options');
    await phone.fill('+54 (9) 11 5555-1234');
    check(await phone.evaluate(el=>el.validity.valid),'formatted phone');
    await phone.fill('12');
    check(await phone.evaluate(el=>!el.validity.valid),'phone constraint');
    await p.reload();
    await visible(phone);
    check((await params.get()).updateTime.isEqual(baseline.updateTime),'config changed');
    console.log('PASS admin options, invalid phone and unchanged config');
  }finally{await context.close()}
}
let seeded=false;
try{
  console.log('QA',prefix);
  baseline=await params.get();
  check(baseline.exists,'missing config');
  browser=await chromium.launch({channel:'chrome',headless:true});
  await seed();seeded=true;
  for(const role of ['report','admin']) await run(role);
}catch(e){
  console.error('FAIL',phase,e.name);
  process.exitCode=1;
}finally{
  try{
    try { await browser?.close(); }
    finally { if(seeded || created.length) await cleanup(); }
  }finally{
    const removed=await Promise.allSettled(accounts.map(async({uid,ref})=>{
      const profile=await ref.get();
      if(profile.data()?.qaMarker===prefix) await ref.delete({lastUpdateTime:profile.updateTime});
      await auth.deleteUser(uid);
      check(!(await ref.get()).exists && await auth.getUser(uid).then(()=>false,e=>e.code==='auth/user-not-found'),'cleanup account');
    }));
    await app.delete();
    check(removed.every(r=>r.status==='fulfilled'),'account cleanup '+prefix);
    console.log('PASS account cleanup',accounts.length);
  }
}
