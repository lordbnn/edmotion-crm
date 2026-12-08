/* edMotion CRM data layer.
   Two back ends with the same interface:
   - CloudStore: Supabase (Postgres + Auth + Realtime). Used when config.js has a Supabase URL and anon key.
     Every record row carries an org_id, and row-level security only lets members of that org read or write it.
   - LocalStore: everything in this browser's localStorage. For trying the app with no setup. Not shared, not secure.
*/
(function(){
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,10);
const now=()=>new Date().toISOString();

/* ---------------- Local (demo) ---------------- */
function LocalStore(){
 const KEY='edm_local_db_v1';
 const load=()=>{try{return JSON.parse(localStorage.getItem(KEY))||null}catch(e){return null}};
 let db=load()||{users:{},orgs:{},members:[],invites:[],records:{},roles:{},session:null};db.roles=db.roles||{};
 const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(db))}catch(e){console.warn('Local storage full or blocked',e)}};
 const subs=new Set(),authCbs=new Set();
 addEventListener('storage',e=>{if(e.key!==KEY)return;const prev=db.session;db=load()||db;subs.forEach(s=>s.push());if(prev!==db.session)authCbs.forEach(f=>f(api.user()))});
  const A=window.EDM_ACCESS;
 const mem=(org,u)=>db.orgs[org]&&db.orgs[org].status!=='suspended'?db.members.find(m=>m.org_id===org&&m.user_id===u&&m.active!==false):null;
 const must=(org,admin)=>{const m=mem(org,db.session);if(!m)throw new Error('You are not a member of this organisation.');if(admin&&m.profile!==A.SYSADMIN)throw new Error('Only a System Administrator can do that.')};
 const ctxFor=org=>{const m=mem(org,db.session)||{};const mr={};db.members.filter(x=>x.org_id===org).forEach(x=>mr[x.user_id]=x.role_id||'');return {me:db.session,profile:m.profile,marketingUser:!!m.marketing_user,myRole:m.role_id||'',roles:db.roles[org]||[],memberRole:mr,sharing:(db.orgs[org]||{}).sharing||{}}};
 const getter=org=>(c,id)=>{const d=((db.records[org]||{})[c]||{})[id];return d?{id,...d}:null};
 const canSee=(org,c,d)=>A.level(ctxFor(org),c,d,getter(org))>=1;
 const guard=(org,c,id,data)=>{const old=((db.records[org]||{})[c]||{})[id]||null;const err=A.check(ctxFor(org),c,old,data,getter(org));if(err)throw new Error(err)};
 const hist=(org,coll,id,data)=>{db.hist=db.hist||{};(db.hist[org]=db.hist[org]||[]).push({c:coll,id,d:data?JSON.parse(JSON.stringify(data)):null,at:now()});if(db.hist[org].length>5000)db.hist[org]=db.hist[org].slice(-5000)};
 const histStart=org=>{db.histStart=db.histStart||{};db.hist=db.hist||{};if(!db.histStart[org]){const t=now();db.histStart[org]=t;const r=db.records[org]||{};db.hist[org]=[];for(const c in r)for(const id in r[c])db.hist[org].push({c,id,d:JSON.parse(JSON.stringify(r[c][id])),at:t})}return db.histStart[org]};
 const reqOk=(org,req)=>{if(!req||!req.name||!req.email||!req.date||String(req.text||'').trim().length<20)throw new Error('Fill in the written request: who sent it, their email, the date, and the request itself (at least 20 characters).');if(!db.members.some(m=>m.org_id===org&&m.active!==false&&m.profile===A.SYSADMIN&&String(m.email||'').toLowerCase()===String(req.email).trim().toLowerCase()))throw new Error(`The request must come from one of this organisation's active System Administrators. ${req.email} is not one.`)};
 const target=(org,at)=>{const t={};for(const h of (db.hist[org]||[]))if(h.at<=at)t[h.c+'\u0001'+h.id]=h;return t};
 const preview=(org,at)=>{const st=histStart(org);if(at<st)throw new Error('History for this organisation starts on '+st.slice(0,16).replace('T',' ')+'. Choose a later date.');if(at>now())throw new Error('Choose a date in the past.');const t=target(org,at),r=db.records[org]||{};let changed=0,removed=0,back=0;const seen=new Set();for(const c in r)for(const id in r[c]){const k=c+'\u0001'+id;seen.add(k);const h=t[k];if(!h||!h.d)removed++;else if(JSON.stringify(h.d)!==JSON.stringify(r[c][id]))changed++}for(const k in t)if(!seen.has(k)&&t[k].d)back++;return {changed,removed,brought_back:back}};
 const act=(org,action,detail,req)=>{db.pact=db.pact||[];db.pact.unshift({org,action,detail,request:req,by:(db.users[db.session]||{}).email||'',at:now()})};
 const api={
  mode:'local',allowSignUp:true,needsPassword:false,
  async init(){},
  async setPassword(){},
  async isPlatformAdmin(){return true},
  async platformOrgs(){return Object.entries(db.orgs).map(([id,o])=>({id,name:o.name,status:o.status||'active',created_at:o.created_at,users:db.members.filter(m=>m.org_id===id&&m.active!==false).length,admins:db.members.filter(m=>m.org_id===id&&m.profile===A.SYSADMIN).map(m=>m.email).join(', '),pending_invites:db.invites.filter(i=>i.org_id===id).length}))},
  async historyInfo(org){const st=histStart(org);save();const r=db.records[org]||{};let n=0;for(const c in r)n+=Object.keys(r[c]).length;return {started:st,records:n,versions:(db.hist[org]||[]).length,admins:db.members.filter(m=>m.org_id===org&&m.active!==false&&m.profile===A.SYSADMIN).map(m=>m.email),actions:(db.pact||[]).filter(a=>a.org===org).slice(0,20)}},
  async restorePreview(org,at){return preview(org,at)},
  async restoreOrg(org,at,req){reqOk(org,req);const pv=preview(org,at);const t=target(org,at);const r=db.records[org]=db.records[org]||{};for(const c in r)for(const id in r[c]){const h=t[c+'\u0001'+id];if(!h||!h.d){delete r[c][id];hist(org,c,id,null)}else if(JSON.stringify(h.d)!==JSON.stringify(r[c][id])){r[c][id]=JSON.parse(JSON.stringify(h.d));hist(org,c,id,h.d)}}for(const k in t){const h=t[k];if(h.d&&!((r[h.c]||{})[h.id])){(r[h.c]=r[h.c]||{})[h.id]=JSON.parse(JSON.stringify(h.d));hist(org,h.c,h.id,h.d)}}act(org,'revert',{...pv,to:at},req);save();subs.forEach(x=>x.push());return pv},
  async resetOrg(org,keep,req){reqOk(org,req);histStart(org);const r=db.records[org]||{};let n=0;const KEEP=['settings','emailtpl','quicktext','mysig'];for(const c in r){if(keep&&KEEP.includes(c))continue;for(const id in r[c]){delete r[c][id];hist(org,c,id,null);n++}}act(org,'reset',{removed:n,kept_settings:!!keep},req);save();subs.forEach(x=>x.push());return n},
  async setOrgStatus(org,st){if(db.orgs[org]){db.orgs[org].status=st;save();subs.forEach(x=>x.push())}},
  async publicSetting(key){return ((db.settings||{})[key]||{}).value||''},
  async platformSettings(){return Object.entries(db.settings||{}).map(([key,v])=>({key,...v}))},
  async setPlatformSetting(key,value,isPublic){db.settings=db.settings||{};db.settings[key]={value,is_public:!!isPublic};save()},
  async paStatus(){return {ok:true,project:'demo',hasToken:false,demo:true}},
  async paSetToken(){throw new Error('Not available in demo mode: there is no Supabase project to configure.')},
  async paClearToken(){},
  async paAuthUpdate(){throw new Error('Not available in demo mode.')},
  async paUsers(){return {ok:true,users:Object.entries(db.users).map(([id,u])=>({id,email:u.email,name:u.name,confirmed:true,banned:!!u.banned,platform_admin:true,created_at:'',last_sign_in_at:'',orgs:db.members.filter(m=>m.user_id===id).map(m=>({id:m.org_id,name:(db.orgs[m.org_id]||{}).name||'',profile:m.profile,active:m.active!==false}))})),pending:db.invites.filter(i=>!Object.values(db.users).some(u=>u.email===i.email)).map(i=>({email:i.email,org:(db.orgs[i.org_id]||{}).name||'',profile:i.profile}))}},
  async paResendInvite(){return {ok:true,sent:'none'}},
  async paSendReset(){return {ok:true}},
  async paSetBlocked(id,b){if(db.users[id]){db.users[id].banned=b;save()}return {ok:true}},
  async paAdmins(){return {ok:true,emails:Object.values(db.users).map(u=>u.email),admins:[]}},
  async paAddAdmin(){return {ok:true,invited:false}},
  async paRemoveAdmin(){throw new Error('In demo mode everyone is a platform administrator.')},
  async createOrgInvite(name,email,fullName){const id='o_'+uid();db.orgs[id]={name,created_by:db.session,created_at:now(),sharing:{},status:'active'};db.records[id]={};db.roles[id]=[];db.invites.push({id:uid(),org_id:id,email:email.trim().toLowerCase(),full_name:fullName||null,profile:A.SYSADMIN,role_id:null,marketing_user:true,created_at:now()});save();return {org_id:id,emailed:false}},
  user(){const u=db.users[db.session];return u?{id:db.session,email:u.email,name:u.name}:null},
  onAuth(cb){authCbs.add(cb)},
  async signUp(email,password,name){email=email.trim().toLowerCase();if(!email)throw new Error('Enter your email.');let id=Object.keys(db.users).find(k=>db.users[k].email===email);if(!id){id='u_'+uid();db.users[id]={email,name:name||email.split('@')[0]}}else if(name)db.users[id].name=name;db.session=id;save();authCbs.forEach(f=>f(api.user()));return api.user()},
  async signIn(email,password){email=email.trim().toLowerCase();const id=Object.keys(db.users).find(k=>db.users[k].email===email);if(!id)return api.signUp(email,password,'');db.session=id;save();authCbs.forEach(f=>f(api.user()));return api.user()},
  async signOut(){db.session=null;save();authCbs.forEach(f=>f(null))},
  async resetPassword(){throw new Error('Demo mode has no passwords.')},
  async changePassword(){throw new Error('Demo mode has no passwords.')},
  canSendEmail:false,async sendEmail(){throw new Error('Demo mode can\'t send email.')},
  async uploadLogo(org,file){return await new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=()=>no(new Error('Could not read the image.'));r.readAsDataURL(file)})},
  async resetMemberPassword(){throw new Error('Demo mode has no passwords, so there is nothing to reset.')},
  async updateName(name){const u=db.users[db.session];if(u){u.name=name;db.members.filter(m=>m.user_id===db.session).forEach(m=>m.display_name=name);save()}},
  async myOrgs(){return db.members.filter(m=>m.user_id===db.session&&m.active!==false&&db.orgs[m.org_id]&&db.orgs[m.org_id].status!=='suspended').map(m=>({id:m.org_id,name:db.orgs[m.org_id].name,profile:m.profile,roleId:m.role_id||'',marketingUser:!!m.marketing_user,sharing:db.orgs[m.org_id].sharing||{}}))},
  async setSharing(org,sh){must(org,1);db.orgs[org].sharing=sh;save();subs.forEach(s=>s.push())},
  async roles(org){must(org);return (db.roles[org]||[]).map(r=>({...r}))},
  async saveRole(org,r){must(org,1);const a=db.roles[org]=db.roles[org]||[];const i=a.findIndex(x=>x.id===r.id);if(i<0)a.push({id:r.id,name:r.name,parent_id:r.parent_id||null});else a[i]={...a[i],name:r.name,parent_id:r.parent_id||null};save();subs.forEach(s=>s.push())},
  async deleteRole(org,id){must(org,1);const a=db.roles[org]||[];const r=a.find(x=>x.id===id);if(!r)return;a.forEach(x=>{if(x.parent_id===id)x.parent_id=r.parent_id||null});db.roles[org]=a.filter(x=>x.id!==id);db.members.forEach(m=>{if(m.org_id===org&&m.role_id===id)m.role_id=null});save();subs.forEach(s=>s.push())},
  async updateMember(org,user,patch){const ks=Object.keys(patch||{});const selfOk=user===db.session&&(((db.records[org]||{}).settings||{}).main||{}).selfGoals!==false;must(org,ks.some(k=>k!=='display_name'&&!(k==='quota'&&selfOk)&&!(k==='digest'&&user===db.session))?1:0);const m=db.members.find(m=>m.org_id===org&&m.user_id===user);if(!m)return;const next={...m,...patch};if(m.profile===A.SYSADMIN&&(next.profile!==A.SYSADMIN||next.active===false)&&!db.members.some(x=>x.org_id===org&&x.user_id!==user&&x.profile===A.SYSADMIN&&x.active!==false))throw new Error('Keep at least one active System Administrator');Object.assign(m,patch);save();subs.forEach(s=>s.push())},
  async createOrg(name){const id='o_'+uid();const u=api.user();db.orgs[id]={name,created_by:u.id,created_at:now(),sharing:{}};db.members.push({org_id:id,user_id:u.id,profile:A.SYSADMIN,role_id:null,marketing_user:true,active:true,display_name:u.name,email:u.email,joined_at:now()});db.records[id]={};db.roles[id]=[];save();return id},
  async renameOrg(org,name){must(org,1);db.orgs[org].name=name;save()},
  async deleteOrg(org){must(org,1);delete db.orgs[org];delete db.roles[org];delete db.records[org];db.members=db.members.filter(m=>m.org_id!==org);db.invites=db.invites.filter(i=>i.org_id!==org);save()},
  async members(org){must(org);return db.members.filter(m=>m.org_id===org).map(m=>({...m}))},
  async invites(org){must(org,1);return db.invites.filter(i=>i.org_id===org)},
  async invite(org,email,o){must(org,1);o=o||{};email=email.trim().toLowerCase();db.invites=db.invites.filter(i=>!(i.org_id===org&&i.email===email));db.invites.push({id:uid(),org_id:org,email,full_name:o.full_name||null,profile:o.profile||A.STANDARD,role_id:o.role_id||null,marketing_user:!!o.marketing_user,created_at:now()});save();return {emailed:false}},
  async revokeInvite(org,id){must(org,1);db.invites=db.invites.filter(i=>i.id!==id);save()},
  async removeMember(org,user){if(user!==db.session)must(org,1);const m=db.members.find(m=>m.org_id===org&&m.user_id===user);if(m&&m.profile===A.SYSADMIN&&!db.members.some(x=>x.org_id===org&&x.user_id!==user&&x.profile===A.SYSADMIN&&x.active!==false))throw new Error('Keep at least one active System Administrator');db.members=db.members.filter(m=>!(m.org_id===org&&m.user_id===user));save();subs.forEach(s=>s.push())},
  async acceptInvites(){const u=api.user();if(!u)return 0;const mine=db.invites.filter(i=>i.email===u.email);for(const i of mine){if(!db.members.some(m=>m.org_id===i.org_id&&m.user_id===u.id))db.members.push({org_id:i.org_id,user_id:u.id,profile:i.profile||A.STANDARD,role_id:i.role_id||null,marketing_user:!!i.marketing_user,active:true,display_name:u.name,email:u.email,joined_at:now()})}db.invites=db.invites.filter(i=>i.email!==u.email);save();return mine.length},
  subscribe(org,onBatch){must(org);const s={push(){const r=db.records[org]||{};onBatch(Object.fromEntries(Object.entries(r).map(([c,docs])=>[c,Object.entries(docs).filter(([id,d])=>canSee(org,c,d)).map(([id,d])=>({id,...d}))])),true)}};subs.add(s);setTimeout(()=>s.push(),0);return ()=>subs.delete(s)},
  async put(org,coll,id,data){must(org);guard(org,coll,id,data);histStart(org);const r=db.records[org]=db.records[org]||{};(r[coll]=r[coll]||{})[id]=data;hist(org,coll,id,data);save();subs.forEach(s=>s.push())},
  async clearSample(org,u){must(org);const r=db.records[org]||{};let n=0;for(const c in r)for(const id in r[c])if(r[c][id]&&r[c][id].sample&&(!u||r[c][id].sampleFor===u)){histStart(org);delete r[c][id];hist(org,c,id,null);n++}save();subs.forEach(s=>s.push());return n},
  async putMany(org,items){must(org);for(const [coll,id,data] of items)guard(org,coll,id,data);const r=db.records[org]=db.records[org]||{};histStart(org);for(const [coll,id,data] of items){(r[coll]=r[coll]||{})[id]=data;hist(org,coll,id,data)}save();subs.forEach(s=>s.push())},
  async del(org,coll,id){must(org);if(((db.records[org]||{})[coll]||{})[id])guard(org,coll,id,null);histStart(org);const r=(db.records[org]||{})[coll];if(r&&r[id]){delete r[id];hist(org,coll,id,null)}save();subs.forEach(s=>s.push())}
 };
 return api;
}

/* ---------------- Cloud (Supabase) ---------------- */
function CloudStore(cfg){
 let sb=null,session=null;const authCbs=new Set();
 const chk=({error,data})=>{if(error)throw new Error(error.message);return data};
 const call=async(name,body)=>{const {data,error}=await sb.functions.invoke(name,{body});if(error){let msg=error.message;try{const j=await error.context.json();if(j&&j.error)msg=j.error}catch(e){}throw new Error(friendly(msg))}if(data&&data.error&&!data.ok)throw new Error(friendly(data.error));return data||{}};
 const friendly=m=>/missing_permissions|Missing required permission/.test(m||'')?'The saved Supabase token is missing a permission this needs. Generate a new token with Project settings and Auth config both set to "Read and write", then replace it under Super Admin → Connection.':m;
 const fn=body=>call('invite-user',body);
 const pa=body=>call('platform-admin',{...body,redirectTo:location.origin+location.pathname});
 const api={
  mode:'cloud',allowSignUp:false,needsPassword:false,
  async init(){
   api.needsPassword=/type=(invite|recovery)/.test(location.hash);
   if(!window.supabase){await new Promise((ok,bad)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';s.onload=ok;s.onerror=()=>bad(new Error('Could not load the Supabase library. Check your connection.'));document.head.appendChild(s)})}
   sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
   session=(await sb.auth.getSession()).data.session;
   sb.auth.onAuthStateChange((ev,s)=>{const before=session&&session.user.id;session=s;const after=s&&s.user.id;if(before!==after)authCbs.forEach(f=>f(api.user()))});
  },
  user(){if(!session)return null;const u=session.user;return {id:u.id,email:u.email,name:(u.user_metadata&&u.user_metadata.name)||u.email.split('@')[0]}},
  onAuth(cb){authCbs.add(cb)},
  async signUp(email,password,name){const d=chk(await sb.auth.signUp({email,password,options:{data:{name},emailRedirectTo:location.origin+location.pathname}}));if(!d.session)return {needsConfirm:true};session=d.session;return api.user()},
  async signIn(email,password,captchaToken){const d=chk(await sb.auth.signInWithPassword({email,password,options:captchaToken?{captchaToken}:undefined}));session=d.session;return api.user()},
  async signOut(){await sb.auth.signOut();session=null;authCbs.forEach(f=>f(null))},
  async resetPassword(email,captchaToken){chk(await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname,captchaToken}))},
  canSendEmail:true,async sendEmail(org,m){return call('send-email',{org_id:org,to:m.to,cc:m.cc||'',bcc:m.bcc||'',subject:m.subject,body:m.body,rel:m.rel||'',sig:m.sig||null})},
  async uploadLogo(org,file){const ext=(file.type.split('/')[1]||'png').replace('jpeg','jpg');const path=`${org}/logo-${Date.now()}.${ext}`;const r=await sb.storage.from('brand').upload(path,file,{upsert:false,contentType:file.type,cacheControl:'31536000'});if(r.error)throw new Error('Could not upload the logo: '+r.error.message);return sb.storage.from('brand').getPublicUrl(path).data.publicUrl},
  async changePassword(current,next,captchaToken){const email=session&&session.user.email;if(!email)throw new Error('Sign in first.');const r=await sb.auth.signInWithPassword({email,password:current,options:captchaToken?{captchaToken}:undefined});if(r.error)throw new Error(/invalid login/i.test(r.error.message)?'Your current password is wrong.':r.error.message);chk(await sb.auth.updateUser({password:next}))},
  async resetMemberPassword(org,user){return fn({action:'reset_password',org_id:org,user_id:user,redirectTo:location.origin+location.pathname})},
  async setPassword(password,name){chk(await sb.auth.updateUser(name?{password,data:{name}}:{password}));api.needsPassword=false;try{history.replaceState(null,'',location.pathname)}catch(e){}},
  async isPlatformAdmin(){try{return !!chk(await sb.rpc('is_platform_admin'))}catch(e){return false}},
  async platformOrgs(){return chk(await sb.rpc('platform_orgs'))},
  async historyInfo(org){return chk(await sb.rpc('platform_history_info',{o:org}))},
  async restorePreview(org,at){return chk(await sb.rpc('platform_restore_preview',{o:org,at}))},
  async restoreOrg(org,at,req){return chk(await sb.rpc('platform_restore_org',{o:org,at,req}))},
  async resetOrg(org,keep,req){return chk(await sb.rpc('platform_reset_org',{o:org,keep_settings:!!keep,req}))},
  async setOrgStatus(org,st){chk(await sb.rpc('platform_set_status',{o:org,new_status:st}))},
  async publicSetting(key){try{const r=await sb.from('platform_settings').select('value').eq('key',key).maybeSingle();return (r.data&&r.data.value)||''}catch(e){return ''}},
  async platformSettings(){return chk(await sb.from('platform_settings').select('*'))},
  async setPlatformSetting(key,value,isPublic){chk(await sb.from('platform_settings').upsert({key,value,is_public:!!isPublic,updated_at:new Date().toISOString()}))},
  paStatus:()=>pa({action:'status'}),
  paSetToken:t=>pa({action:'set_token',token:t}),
  paClearToken:()=>pa({action:'clear_token'}),
  paAuthUpdate:patch=>pa({action:'auth_update',patch}),
  paUsers:()=>pa({action:'users'}),
  paResendInvite:email=>pa({action:'resend_invite',email}),
  paSendReset:email=>pa({action:'send_reset',email}),
  paSetBlocked:(user_id,blocked)=>pa({action:'set_blocked',user_id,blocked}),
  paAdmins:()=>pa({action:'platform_admins'}),
  paAddAdmin:email=>pa({action:'add_platform_admin',email}),
  paRemoveAdmin:email=>pa({action:'remove_platform_admin',email}),
  async createOrgInvite(name,email,fullName){return fn({action:'create_org',org_name:name,email,full_name:fullName||null,redirectTo:location.origin+location.pathname})},
  async updateName(name){chk(await sb.auth.updateUser({data:{name}}));chk(await sb.from('org_members').update({display_name:name}).eq('user_id',session.user.id))},
  async myOrgs(){const rows=chk(await sb.from('org_members').select('profile,role_id,marketing_user,active, orgs(id,name,sharing)').eq('user_id',session.user.id).eq('active',true));return rows.filter(r=>r.orgs).map(r=>({id:r.orgs.id,name:r.orgs.name,profile:r.profile,roleId:r.role_id||'',marketingUser:!!r.marketing_user,sharing:r.orgs.sharing||{}}))},
  async setSharing(org,sh){chk(await sb.from('orgs').update({sharing:sh}).eq('id',org))},
  async roles(org){return chk(await sb.from('org_roles').select('*').eq('org_id',org))},
  async saveRole(org,r){chk(await sb.from('org_roles').upsert({org_id:org,id:r.id,name:r.name,parent_id:r.parent_id||null},{onConflict:'org_id,id'}))},
  async deleteRole(org,id){const all=chk(await sb.from('org_roles').select('*').eq('org_id',org));const r=all.find(x=>x.id===id);if(!r)return;chk(await sb.from('org_roles').update({parent_id:r.parent_id||null}).eq('org_id',org).eq('parent_id',id));chk(await sb.from('org_members').update({role_id:null}).eq('org_id',org).eq('role_id',id));chk(await sb.from('org_roles').delete().eq('org_id',org).eq('id',id))},
  async updateMember(org,user,patch){chk(await sb.from('org_members').update(patch).eq('org_id',org).eq('user_id',user))},
  async createOrg(name){return chk(await sb.rpc('create_org',{org_name:name,member_name:api.user().name}))},
  async renameOrg(org,name){chk(await sb.from('orgs').update({name}).eq('id',org))},
  async deleteOrg(org){chk(await sb.from('orgs').delete().eq('id',org))},
  async members(org){return chk(await sb.from('org_members').select('*').eq('org_id',org))},
  async invites(org){return chk(await sb.from('invites').select('*').eq('org_id',org))},
  async invite(org,email,o){o=o||{};return fn({action:'invite',org_id:org,email,full_name:o.full_name||null,profile:o.profile||'Standard User',role_id:o.role_id||null,marketing_user:!!o.marketing_user,redirectTo:location.origin+location.pathname})},
  async revokeInvite(org,id){chk(await sb.from('invites').delete().eq('id',id))},
  async removeMember(org,user){chk(await sb.from('org_members').delete().eq('org_id',org).eq('user_id',user))},
  async acceptInvites(){const md=(session&&session.user.user_metadata)||{};return chk(await sb.rpc('accept_invites',{member_name:md.name||null}))||0},
  subscribe(org,onBatch){
   let alive=true;const map={};
   const emit=full=>{if(!alive)return;const out={};for(const c in map)out[c]=Object.values(map[c]);onBatch(out,full)};
   const apply=row=>{const c=map[row.coll]=map[row.coll]||{};if(row.deleted)delete c[row.id];else c[row.id]={id:row.id,...row.data}};
   const load=async()=>{const fresh={};let from=0;const N=1000;for(;;){const rows=chk(await sb.from('records').select('coll,id,data,deleted').eq('org_id',org).eq('deleted',false).range(from,from+N-1));rows.forEach(row=>{(fresh[row.coll]=fresh[row.coll]||{})[row.id]={id:row.id,...row.data}});if(rows.length<N)break;from+=N}for(const k in map)delete map[k];Object.assign(map,fresh);emit(true)};
   load().catch(e=>onBatch(null,false,e));
   // Records that stop being visible (e.g. reassigned to someone else) send no live event, so reload when the tab comes back into view.
   const onVis=()=>{if(document.visibilityState==='visible')load().catch(()=>{})};document.addEventListener('visibilitychange',onVis);
   const ch=sb.channel('rec-'+org).on('postgres_changes',{event:'*',schema:'public',table:'records',filter:'org_id=eq.'+org},p=>{if(p.new&&p.new.id){apply(p.new);emit(false)}}).subscribe();
   return ()=>{alive=false;sb.removeChannel(ch);document.removeEventListener('visibilitychange',onVis)};
  },
  async put(org,coll,id,data){chk(await sb.rpc('put_records',{o:org,items:[{coll,id,data}]}))},
  async clearSample(org,u){const {data,error}=await sb.rpc('clear_sample',{o:org,u:u||null});if(error)throw new Error(friendly(error.message));return data||0},
  async putMany(org,items){for(let i=0;i<items.length;i+=200)chk(await sb.rpc('put_records',{o:org,items:items.slice(i,i+200).map(([coll,id,data])=>({coll,id,data}))}))},
  async del(org,coll,id){chk(await sb.rpc('put_records',{o:org,items:[{coll,id,data:{},deleted:true}]}))}
 };
 return api;
}

const cfg=window.EDM_CONFIG||{};
window.Store=(cfg.supabaseUrl&&cfg.supabaseAnonKey)?CloudStore(cfg):LocalStore();
})();
