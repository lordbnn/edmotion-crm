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
 let db=load()||{users:{},orgs:{},members:[],invites:[],records:{},session:null};
 const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(db))}catch(e){console.warn('Local storage full or blocked',e)}};
 const subs=new Set(),authCbs=new Set();
 addEventListener('storage',e=>{if(e.key!==KEY)return;const prev=db.session;db=load()||db;subs.forEach(s=>s.push());if(prev!==db.session)authCbs.forEach(f=>f(api.user()))});
 const role=(org,u)=>(db.members.find(m=>m.org_id===org&&m.user_id===u)||{}).role;
 const must=(org,admin)=>{const r=role(org,db.session);if(!r)throw new Error('You are not a member of this organisation.');if(admin&&!(r==='owner'||r==='admin'))throw new Error('Only admins can do that.')};
 const OWNABLE=['lead','account','contact','opp','case','campaign','task','event','invoice'];
 const canSee=(org,c,d)=>{const r=role(org,db.session);if(!r)return false;if(r!=='member')return true;if(((db.orgs[org]||{}).visibility||'team')==='team')return true;if(!OWNABLE.includes(c))return true;return !d.owner||d.owner===db.session};
 const api={
  mode:'local',
  async init(){},
  user(){const u=db.users[db.session];return u?{id:db.session,email:u.email,name:u.name}:null},
  onAuth(cb){authCbs.add(cb)},
  async signUp(email,password,name){email=email.trim().toLowerCase();if(!email)throw new Error('Enter your email.');let id=Object.keys(db.users).find(k=>db.users[k].email===email);if(!id){id='u_'+uid();db.users[id]={email,name:name||email.split('@')[0]}}else if(name)db.users[id].name=name;db.session=id;save();authCbs.forEach(f=>f(api.user()));return api.user()},
  async signIn(email,password){email=email.trim().toLowerCase();const id=Object.keys(db.users).find(k=>db.users[k].email===email);if(!id)return api.signUp(email,password,'');db.session=id;save();authCbs.forEach(f=>f(api.user()));return api.user()},
  async signOut(){db.session=null;save();authCbs.forEach(f=>f(null))},
  async resetPassword(){throw new Error('Demo mode has no passwords.')},
  async updateName(name){const u=db.users[db.session];if(u){u.name=name;db.members.filter(m=>m.user_id===db.session).forEach(m=>m.display_name=name);save()}},
  async myOrgs(){return db.members.filter(m=>m.user_id===db.session).map(m=>({id:m.org_id,name:(db.orgs[m.org_id]||{}).name||'(deleted)',role:m.role,visibility:(db.orgs[m.org_id]||{}).visibility||'team'}))},
  async setVisibility(org,v){must(org,1);db.orgs[org].visibility=v;save();subs.forEach(s=>s.push())},
  async createOrg(name){const id='o_'+uid();const u=api.user();db.orgs[id]={name,created_by:u.id,created_at:now()};db.members.push({org_id:id,user_id:u.id,role:'owner',display_name:u.name,email:u.email,joined_at:now()});db.records[id]={};save();return id},
  async renameOrg(org,name){must(org,1);db.orgs[org].name=name;save()},
  async deleteOrg(org){if(role(org,db.session)!=='owner')throw new Error('Only the owner can delete the organisation.');delete db.orgs[org];delete db.records[org];db.members=db.members.filter(m=>m.org_id!==org);db.invites=db.invites.filter(i=>i.org_id!==org);save()},
  async members(org){must(org);return db.members.filter(m=>m.org_id===org).map(m=>({...m}))},
  async invites(org){must(org,1);return db.invites.filter(i=>i.org_id===org)},
  async invite(org,email,r){must(org,1);email=email.trim().toLowerCase();if(db.invites.some(i=>i.org_id===org&&i.email===email))return;db.invites.push({id:uid(),org_id:org,email,role:r||'member',created_at:now()});save()},
  async revokeInvite(org,id){must(org,1);db.invites=db.invites.filter(i=>i.id!==id);save()},
  async setRole(org,user,r){must(org,1);const m=db.members.find(m=>m.org_id===org&&m.user_id===user);if(m&&m.role!=='owner')m.role=r;save()},
  async removeMember(org,user){if(user!==db.session)must(org,1);db.members=db.members.filter(m=>!(m.org_id===org&&m.user_id===user&&m.role!=='owner'));save()},
  async acceptInvites(){const u=api.user();if(!u)return 0;const mine=db.invites.filter(i=>i.email===u.email);for(const i of mine){if(!db.members.some(m=>m.org_id===i.org_id&&m.user_id===u.id))db.members.push({org_id:i.org_id,user_id:u.id,role:i.role,display_name:u.name,email:u.email,joined_at:now()})}db.invites=db.invites.filter(i=>i.email!==u.email);save();return mine.length},
  subscribe(org,onBatch){must(org);const s={push(){const r=db.records[org]||{};onBatch(Object.fromEntries(Object.entries(r).map(([c,docs])=>[c,Object.entries(docs).filter(([id,d])=>canSee(org,c,d)).map(([id,d])=>({id,...d}))])),true)}};subs.add(s);setTimeout(()=>s.push(),0);return ()=>subs.delete(s)},
  async put(org,coll,id,data){must(org);const r=db.records[org]=db.records[org]||{};(r[coll]=r[coll]||{})[id]=data;save();subs.forEach(s=>s.push())},
  async putMany(org,items){must(org);const r=db.records[org]=db.records[org]||{};for(const [coll,id,data] of items)(r[coll]=r[coll]||{})[id]=data;save();subs.forEach(s=>s.push())},
  async del(org,coll,id){must(org);const r=(db.records[org]||{})[coll];if(r)delete r[id];save();subs.forEach(s=>s.push())}
 };
 return api;
}

/* ---------------- Cloud (Supabase) ---------------- */
function CloudStore(cfg){
 let sb=null,session=null;const authCbs=new Set();
 const chk=({error,data})=>{if(error)throw new Error(error.message);return data};
 const api={
  mode:'cloud',
  async init(){
   if(!window.supabase){await new Promise((ok,bad)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';s.onload=ok;s.onerror=()=>bad(new Error('Could not load the Supabase library. Check your connection.'));document.head.appendChild(s)})}
   sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
   session=(await sb.auth.getSession()).data.session;
   sb.auth.onAuthStateChange((ev,s)=>{const before=session&&session.user.id;session=s;const after=s&&s.user.id;if(before!==after)authCbs.forEach(f=>f(api.user()))});
  },
  user(){if(!session)return null;const u=session.user;return {id:u.id,email:u.email,name:(u.user_metadata&&u.user_metadata.name)||u.email.split('@')[0]}},
  onAuth(cb){authCbs.add(cb)},
  async signUp(email,password,name){const d=chk(await sb.auth.signUp({email,password,options:{data:{name},emailRedirectTo:location.origin+location.pathname}}));if(!d.session)return {needsConfirm:true};session=d.session;return api.user()},
  async signIn(email,password){const d=chk(await sb.auth.signInWithPassword({email,password}));session=d.session;return api.user()},
  async signOut(){await sb.auth.signOut();session=null;authCbs.forEach(f=>f(null))},
  async resetPassword(email){chk(await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname}))},
  async updateName(name){chk(await sb.auth.updateUser({data:{name}}));chk(await sb.from('org_members').update({display_name:name}).eq('user_id',session.user.id))},
  async myOrgs(){const rows=chk(await sb.from('org_members').select('role, orgs(id,name,visibility)').eq('user_id',session.user.id));return rows.filter(r=>r.orgs).map(r=>({id:r.orgs.id,name:r.orgs.name,role:r.role,visibility:r.orgs.visibility||'team'}))},
  async setVisibility(org,v){chk(await sb.from('orgs').update({visibility:v}).eq('id',org))},
  async createOrg(name){return chk(await sb.rpc('create_org',{org_name:name,member_name:api.user().name}))},
  async renameOrg(org,name){chk(await sb.from('orgs').update({name}).eq('id',org))},
  async deleteOrg(org){chk(await sb.from('orgs').delete().eq('id',org))},
  async members(org){return chk(await sb.from('org_members').select('*').eq('org_id',org))},
  async invites(org){return chk(await sb.from('invites').select('*').eq('org_id',org))},
  async invite(org,email,role){chk(await sb.from('invites').upsert({org_id:org,email:email.trim().toLowerCase(),role:role||'member'},{onConflict:'org_id,email'}))},
  async revokeInvite(org,id){chk(await sb.from('invites').delete().eq('id',id))},
  async setRole(org,user,role){chk(await sb.from('org_members').update({role}).eq('org_id',org).eq('user_id',user).neq('role','owner'))},
  async removeMember(org,user){chk(await sb.from('org_members').delete().eq('org_id',org).eq('user_id',user).neq('role','owner'))},
  async acceptInvites(){return chk(await sb.rpc('accept_invites',{member_name:api.user().name}))||0},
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
  async put(org,coll,id,data){chk(await sb.from('records').upsert({org_id:org,coll,id,data,deleted:false},{onConflict:'org_id,coll,id'}))},
  async putMany(org,items){for(let i=0;i<items.length;i+=200)chk(await sb.from('records').upsert(items.slice(i,i+200).map(([coll,id,data])=>({org_id:org,coll,id,data,deleted:false})),{onConflict:'org_id,coll,id'}))},
  async del(org,coll,id){chk(await sb.from('records').update({deleted:true,data:{}}).eq('org_id',org).eq('coll',coll).eq('id',id))}
 };
 return api;
}

const cfg=window.EDM_CONFIG||{};
window.Store=(cfg.supabaseUrl&&cfg.supabaseAnonKey)?CloudStore(cfg):LocalStore();
})();
