/* edMotion CRM: hover and focus tooltips for buttons and links across every page.
   One floating tip, shown after a short pause, placed above (or below) the element and kept on screen.
   Text comes from, in order: data-tip, title (moved so the browser's own tip doesn't double up),
   the action dictionary below, or the button's label dictionary. */
(function(){
const ACT={ // record actions (data-act)
 convert:'Turn this lead into an account, a contact and (optionally) an opportunity',owner:'Hand this record to another user',edit:'Change the details of this record',
 del:'Delete this record. You will be asked to confirm',tocamp:'Add this person to a marketing campaign',newcontact:'Create a contact linked to this account',
 newopp:'Create a new opportunity (deal) for this account',newcase:'Log a new support case for this account',invoice:'Create an invoice from this order or deal',
 close:'Mark this case as resolved',publish:'Make this article visible to the team',archive:'Hide this article from the knowledge base without deleting it',
 addmembers:'Add leads or contacts to this campaign',post:'Mark this invoice as final and sent to the customer',paid:'Record that this invoice has been paid'};
const NEWC={lead:'Add a new lead: a person who might buy',contact:'Add a new contact person',account:'Add a new company or organisation',opp:'Start a new opportunity (deal)',
 case:'Log a new support case',task:'Create a task with a due date',event:'Put a meeting or call in the calendar',campaign:'Create a new marketing campaign',segment:'Create a new audience segment',
 product:'Add a product or service you sell',pricebook:'Create a new price book',order:'Create a new order',invoice:'Create a new invoice',article:'Write a new knowledge article',quicktext:'Save a reusable text snippet'};
const T={ // by data-a
 new:e=>NEWC[e.dataset.c]||'Create a new record',
 act:e=>ACT[e.dataset.act],
 view:'Change which records this list shows',sort:'Sort by this column. Click again to reverse the order',disp:'Switch between the table and the board (Kanban) view',
 sel:'Select this row for a bulk action',selall:'Select every row on this page',massowner:'Give the selected records to another user',massstage:'Move the selected deals to another stage',
 massdel:'Delete the selected records. You will be asked to confirm',masscamp:'Add the selected people to a campaign',mstatus:'Change the status of the selected records',
 import:'Bring in records from a CSV file',expand:'Show more or fewer items',done:'Mark this task as completed',linemenu:'More actions for this line',
 dial:'Call this number on your phone, then log the result',wa:'Open WhatsApp with this number, then log the message',mailrec:'Write and send an email from this record; it is logged on the timeline',
 ctab:'Switch between Email, Log a Call, New Task and New Event',cchan:'Choose how you made contact',ccall:'Save this call or message to the timeline',ctask:'Save this task on the record',cevent:'Add this event to the calendar',csend:'Send this email and log it on the timeline',
 cvtask:'Create a follow-up task on the new opportunity',openact:'Open this task or event', qt:'Insert a saved Quick Text snippet', attach:'Attach a file to this record',detach:'Remove this attachment',addcomment:'Post your comment',
 pset:'Move the record to the selected stage',psel:'Select this stage to see what to do in it',pnext:'Move on to the next stage',closedstage:'Choose how the deal ended: won or lost',
 todof:'Filter your to-do list',todoclose:'Close the to-do list',calm:'Show the previous or next period',calday:'See everything on this day',
 settarget:'Set the revenue target this progress bar measures against',mine:'Show your own numbers, or the whole team or company',
 anaf:'Filter this report',anacoll:'Show or hide this section',prdays:'Change the period the report covers',prscope:'Show the report for you, your team or the whole company',prprint:'Save the report as a PDF or print it',
 gotoview:'Open the records this is about',tplseed:'Add ready-made templates for each stage (you can edit them)',pdprev:'See how many records would change, without changing anything',pdrevert:'Put this organisation back to how it was at that date and time',pdreset:'Remove every record in this organisation',dupmerge:'Combine these records into one, keeping the values you choose',teamedit:'Create or edit a sales team: manager, members and target',teamdel:'Delete this team (people and their targets stay)',listmail:'Send one personal email to each selected person',ccshow:'Add people to copy (Cc) or blind copy (Bcc)',sigsave:'Save the company part of everyone\'s email signature',mysigsave:'Save your job title, phone and LinkedIn for your signature',siglogox:'Take the logo out of the signature',qtseed:'Add ready-made call scripts, voicemails, objection replies and WhatsApp/LinkedIn messages',tpl:'Fill the subject and message from a template',gfix:'Go to where this is filled in',gchk:'Tick this once it is true',stadd:'Add a requirement to this stage',strm:'Remove this requirement',stsave:'Save stage requirements and how stages move',streset:'Load the recommended requirements',line:'Show the pipeline for this product line',lnadd:'Add another product line',lnrm:'Remove this product line',lnsave:'Save product lines and who sells them',prline:'Show the report for one product line',fxq:'Search your records, or ask a question about them',fxclose:'Close this answer',bell:'Reminders: what to do next, most urgent first',remgo:'Open the record to do this now',remsnooze:'Hide this reminder until tomorrow',remdismiss:'Hide this reminder for good',
 lvedit:'Edit or delete this list view',lvadd:'Add another filter',lvrm:'Remove this filter',lvsave:'Save this list view',lvdel:'Delete this list view',lvfield:'Choose a field to filter on',lvop:'Choose how to compare',
 loadsample:'Load made-up records (only before real records exist)',smpfor:'Choose whether sample data is for everyone or one person',clrall:'Remove the chosen sample data (everyone, or one person)',loadcat:'Add the five edMotion for Teams courses as products',
 saveorg:'Save your company details',savename:'Save your name',saveph:'Save the prospecting targets and reminder settings',mydigest:'Turn your Tuesday summary email on or off',
 invite:'Email an invitation to join this organisation',newuser:'Invite a new person to your organisation',rmmember:'Remove this person from the organisation',revoke:'Cancel this invitation',
 mreset:'Email this person a link to reset their password',chpw:'Change your password',roleadd:'Add a role to the hierarchy',roleedit:'Rename or move this role',roledel:'Delete this role',
 addrole:'Add a role',rmrole:'Remove this role',shedit:'Edit this sharing rule',shsave:'Save the sharing rule',shcancel:'Discard changes',addrule:'Add a rule',rmrule:'Remove this rule',
 auto:'Turn this automation on or off',addentry:'Add a price book entry',rmentry:'Remove this entry',addiline:'Add a line to this invoice',newrel:'Create a related record',
 insertart:'Insert this article into your reply',viewart:'Read this article',vote:'Mark this article as helpful',segcamp:'Send this segment to a campaign',
 delorg:'Permanently delete this organisation and all its data. You will be asked to confirm',rmuser:'Remove this user',
 mupd:e=>({profile:'Choose what this person can do (their profile)',role_id:'Choose where this person sits in the role hierarchy',marketing_user:'Let this person manage campaigns and segments',active:'Untick to stop this person signing in, without deleting them',quota:'This person\'s revenue target for the quarter'})[e.dataset.f]||'',
 kq:'Search the knowledge base',lq:'Search this list',paadduser:'Create a user in any organisation',paaddadmin:'Give someone Super Admin access',parmadmin:'Remove Super Admin access',
 pareset:'Send a password reset email',pareinv:'Send the invitation email again',pablock:'Block or unblock this user from signing in',paclear:'Clear this setting',
 pasave:'Save these platform settings',patoken:'Save the database access key (from Supabase)',patpl:'Fill in the branded edMotion email template',pauq:'Search users',pfcreate:'Create the organisation and invite its administrator',pfstatus:'Suspend or reactivate this organisation'
};
const LBL={ // by visible label, for buttons without an action above
 '☰ To Do List':'Show your tasks: overdue first, then today and upcoming','Open deal':'Open this opportunity','Open':'Open this organisation','View':'Open this record','Reminder settings ›':'Change how many touches and reminders you get',
 'Save':'Save your changes','Cancel':'Close without saving','Save & New':'Save and start another one straight away','Clear sample data':'Remove every sample record for all users in this organisation',
 'View All':'Open the full list','Edit company target':'Set the revenue target for the whole company','Set my target':'Set your own revenue target','Sign out':'Sign out of edMotion CRM',
 'Next ›':'Go forward','‹ Previous':'Go back','Today':'Jump to today','Download PDF':'Save the report as a PDF or print it','Open leads':'Go to your leads list'};
const RAIL={home:'Your quarter, pipeline health and what to do next',contacts:'People and companies',accounts:'Companies and organisations you work with',sales:'Leads, opportunities, quotes and sales reports',
 service:'Support cases and the knowledge base',marketing:'Campaigns, segments and email',commerce:'Products, price books, orders and invoices',automation:'Rules that do routine work for you',
 learn:'Guides, routines and the glossary',settings:'Company, users, roles and other setup',platform:'Super Admin console for every organisation'};
const TAB={lead:'People who might buy, before they are qualified',contact:'People you deal with at your accounts',account:'Companies and organisations you work with',opp:'Deals you are working on, stage by stage',product:'What you sell',pricebook:'Prices for each product',emailtpl:'Reusable emails for each stage',quicktext:'Call scripts and reusable text snippets',calendar:'Your meetings and calls by day, week or month',analytics:'Reports and dashboards',invoice:'Bills sent to customers',order:'Orders customers have placed',case:'Customer questions and problems to resolve',article:'Help articles for the team and customers',campaign:'Marketing campaigns and their results',segment:'Groups of leads and contacts to target',home:'Overview of this workspace'};
const ID={q:'Search all records by name, email or phone',orgsel:'Switch between organisations you belong to',ubtn:'Your account: setup, guides, password and sign out',mode:'You are in demo mode: data stays in this browser'};
function text(el){
 if(el.dataset.tip)return el.dataset.tip;
 const t=el.getAttribute('title');if(t){el.dataset.tip=t;el.removeAttribute('title');if(!el.getAttribute('aria-label')&&!el.textContent.trim())el.setAttribute('aria-label',t);return t}
 if(el.id&&ID[el.id])return ID[el.id];
 const a=el.dataset.a;if(a&&T[a]){const v=typeof T[a]==='function'?T[a](el):T[a];if(v)return v}
 if(el.closest('#rail')){const h=(el.getAttribute('href')||'').replace('#','').split('-')[0];if(RAIL[h])return RAIL[h]}
 if(el.closest('.tabs')){const m=(el.getAttribute('href')||'').match(/^#[a-z]+(?:-([a-z]+))?$/);if(m&&TAB[m[1]||'home'])return TAB[m[1]||'home']}
 const l=(el.textContent||'').trim();if(LBL[l])return LBL[l];
 const o=l.match(/^Open (.+) ›$/);if(o)return 'Open the '+o[1]+' this report is based on';
 if(!l&&el.getAttribute('aria-label'))return el.getAttribute('aria-label'); // icon-only buttons
 return '';
}
let tip,timer,cur;
function ensure(){if(!tip){tip=document.createElement('div');tip.id='tip';tip.setAttribute('role','tooltip');document.body.appendChild(tip)}}
function show(el){const s=text(el);if(!s)return;ensure();tip.textContent=s;tip.className='';cur=el;el.setAttribute('aria-describedby','tip');
 const r=el.getBoundingClientRect(),w=tip.offsetWidth,h=tip.offsetHeight,vw=innerWidth;
 let x=r.left+r.width/2-w/2;x=Math.max(8,Math.min(vw-w-8,x));let y=r.top-h-8,below=false;if(y<8){y=r.bottom+8;below=true}
 tip.style.left=x+'px';tip.style.top=y+'px';tip.className='on'+(below?' below':'')}
function hide(){clearTimeout(timer);if(tip)tip.className='';if(cur){cur.removeAttribute('aria-describedby');cur=null}}
const SEL='button,a.btn,[data-a],#rail a,.tabs a,[data-tip],[title],select#orgsel,input#q';
function target(e){const el=e.target.closest&&e.target.closest(SEL);if(!el||el.disabled&&!el.dataset.tip)return null;return el}
if(matchMedia('(hover:hover)').matches){
 document.addEventListener('mouseover',e=>{const el=target(e);if(el===cur)return;hide();if(!el)return;timer=setTimeout(()=>show(el),cur?60:380)});
 document.addEventListener('mouseout',e=>{const el=target(e);if(el&&!el.contains(e.relatedTarget))hide()});
}
document.addEventListener('focusin',e=>{const el=target(e);hide();if(el&&el.matches(':focus-visible'))timer=setTimeout(()=>show(el),250)});
document.addEventListener('focusout',hide);document.addEventListener('click',hide,true);addEventListener('scroll',hide,true);
document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
window.edmTip={text};
})();
