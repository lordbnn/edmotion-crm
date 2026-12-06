/* Record access, copied from Salesforce Starter's security model:
   - Profiles: "System Administrator" (View All / Modify All Data, Setup) and "Standard User"
     (object permissions below, read from the Standard User profile).
   - Marketing User checkbox on the user: lets a Standard User create/edit/delete campaigns.
   - Role hierarchy: users see and edit everything owned by users in roles below theirs
     ("Grant Access Using Hierarchies", always on for standard objects, optional for Knowledge).
   - Organization-Wide Defaults per object, with the same options and defaults as Salesforce.
   Access levels: 0 none, 1 read, 2 read/edit, 3 read/edit/transfer, 4 full (incl. delete).
   The same rules are enforced in the database (supabase/schema.sql) for cloud mode. */
(function(){
const OWD_OPTIONS={
 lead:['Private','Public Read Only','Public Read/Write','Public Read/Write/Transfer'],
 account:['Private','Public Read Only','Public Read/Write'],
 contact:['Controlled by Parent','Private','Public Read Only','Public Read/Write'],
 opp:['Private','Public Read Only','Public Read/Write'],
 case:['Private','Public Read Only','Public Read/Write','Public Read/Write/Transfer'],
 campaign:['Private','Public Read Only','Public Read/Write','Public Full Access'],
 activity:['Private','Controlled by Parent'],
 calendar:['Hide Details','Hide Details and Add Events','Show Details','Show Details and Add Events','Full Access'],
 pricebook:['No Access','View Only','Use'],
 product:['Private','Public Read Only','Public Read/Write'],
 invoice:['Private','Public Read Only','Public Read/Write'],
 quicktext:['Private','Public Read Only','Public Read/Write'],
 article:['Private','Public Read Only','Public Read/Write']
};
const OWD_LABEL={lead:'Lead',account:'Account and Order',contact:'Contact',opp:'Opportunity',case:'Case',campaign:'Campaign',activity:'Activity',calendar:'Calendar',pricebook:'Price Book',product:'Product',invoice:'Invoice',quicktext:'Quick Text',article:'Knowledge'};
// Defaults as configured in the edMotion Salesforce org
const OWD_DEFAULT={lead:'Public Read/Write/Transfer',account:'Public Read/Write',contact:'Controlled by Parent',opp:'Public Read/Write',case:'Public Read/Write/Transfer',campaign:'Public Full Access',activity:'Private',calendar:'Hide Details and Add Events',pricebook:'Use',product:'Public Read/Write',invoice:'Public Read/Write',quicktext:'Private',article:'Public Read/Write',articleHierarchy:true};
// Standard User profile object permissions (Read, Create, Edit, Delete)
const STD_PERMS={lead:'CRED',account:'CRED',contact:'CRED',opp:'CRED',case:'CRE',campaign:'R',segment:'R',product:'R',pricebook:'R',article:'CRED',quicktext:'R',invoice:'CRED',task:'CRED',event:'CRED',settings:'R',member:'R',listview:'CRED',emailtpl:'CRED'};
const SYSADMIN='System Administrator',STANDARD='Standard User';
const LEVEL={'Private':0,'Public Read Only':1,'Public Read/Write':2,'Public Read/Write/Transfer':3,'Public Full Access':4,'No Access':0,'View Only':1,'Use':1};

function perms(ctx,c){if(ctx.profile===SYSADMIN)return 'CRED';let p=STD_PERMS[c];if(p==null)p='R';if((c==='campaign'||c==='segment')&&ctx.marketingUser)p='CRED';return p}
function ownerOf(d){return (d&&(d.owner||d.createdBy))||''}
function isAbove(ctx,ownerId){if(!ctx.myRole)return false;let r=ctx.memberRole[ownerId];const seen=new Set();while(r&&!seen.has(r)){seen.add(r);const role=ctx.roles.find(x=>x.id===r);if(!role)return false;if(role.parent_id===ctx.myRole)return true;r=role.parent_id}return false}
function sharing(ctx,k){const s=ctx.sharing||{};return s[k]||OWD_DEFAULT[k]}
function level(ctx,c,d,get,depth=0){
 if(!ctx||!ctx.profile)return 0;
 if(ctx.profile===SYSADMIN)return 4;
 const own=ownerOf(d);if(own&&own===ctx.me)return 4;
 if(c==='listview')return d&&d.share==='all'?1:0; // a list view: its owner (above) or everyone if shared
 const k=(c==='task'||c==='event')?'activity':c;
 const hier=k==='article'?((ctx.sharing||{}).articleHierarchy!==false):true;
 if(hier&&own&&isAbove(ctx,own))return 4;
 if(!(k in OWD_OPTIONS)){if(c==='settings'||c==='member')return 1;return (c==='segment'&&ctx.marketingUser)?2:1}
 const v=sharing(ctx,k);
 if(k==='contact'&&v==='Controlled by Parent'){if(!d.accountId||depth>3)return 0;const a=get('account',d.accountId);return a?level(ctx,'account',a,get,depth+1):0}
 if(k==='activity'){const rel=String(d.rel||'');if(!rel||depth>3)return 0;const [pc,pid]=rel.split(':');const p=get(pc,pid);if(!p)return 0;const pl=level(ctx,pc,p,get,depth+1);return v==='Private'?Math.min(pl,1):pl}
 return LEVEL[v]??0;
}
/* Returns an error message, or '' if the change is allowed. old = existing record (or null), nu = new data (or null for delete). */
function check(ctx,c,old,nu,get){
 if(!ctx||!ctx.profile)return 'You are not a member of this organisation.';
 if(ctx.profile===SYSADMIN)return '';
 const p=perms(ctx,c);
 if(c==='settings'||c==='member')return 'Only a System Administrator can change this.';
 if(c==='listview'&&nu&&nu.share==='all')return 'Only a System Administrator can share a list view with all users.';
 if(!old){return p.includes('C')?'':'Your profile does not allow you to create this kind of record.'}
 const l=level(ctx,c,old,get);
 if(!nu){if(!p.includes('D'))return 'Your profile does not allow deleting this kind of record.';return l>=4?'':'Only the owner, someone above them in the role hierarchy, or an administrator can delete this record.'}
 if(!p.includes('E'))return 'Your profile does not allow editing this kind of record.';
 if(l<2)return 'You have read-only access to this record.';
 if((nu.owner||'')!==(old.owner||'')&&l<3)return 'Only the owner, someone above them in the role hierarchy, or an administrator can change the owner.';
 return '';
}
window.EDM_ACCESS={OWD_OPTIONS,OWD_LABEL,OWD_DEFAULT,STD_PERMS,SYSADMIN,STANDARD,perms,level,check,ownerOf};
})();
