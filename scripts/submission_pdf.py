"""Rebuild the four-page submission from the repository root on Windows with ReportLab and Pillow."""
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.utils import simpleSplit, ImageReader
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
for f,n in zip(['R','B','T','I'],['segoeui','segoeuib','georgia','georgiai']):
 fm.registerFont(TTFont(f,'C:/Windows/Fonts/'+n+'.ttf'))
out=Path('docs/WarmSeatAI.pdf')
c=Canvas(str(out),pagesize=(600,846),pageCompression=1)
c.setTitle('WarmSeatAI | Shaadi Seating Solver')
c.setAuthor('WarmSeatAI')
c.setSubject('Winter wedding seating, late RSVPs and the AWS architecture')
url="https://main.d2oy1l8w463155.amplifyapp.com/"
green='#103a32'; ink='#243c36'; gold='#96611f'; pale='#fbf9f3'; white='#ffffff'; sand='#edcf8e'; rule='#d6d8cd'
def rect(x,y,w,h,color,r=0):
 c.setFillColor(HexColor(color));c.roundRect(x,846-y-h,w,h,r,stroke=0,fill=1)
def t(x,y,s,z=11,f='R',col=ink,center=False):
 c.setFillColor(HexColor(col));c.setFont(f,z)
 if center:x-=fm.stringWidth(s,f,z)/2
 assert x+fm.stringWidth(s,f,z)<600,s
 c.drawString(x,846-y,s)
def p(x,y,w,s,z=11.4,dy=16,col=ink):
 lines=simpleSplit(s,'R',z,w)
 for line in lines:t(x,y,line,z,'R',col);y+=dy
def line(x,y,x2,y2,color=rule):
 c.setStrokeColor(HexColor(color));c.setLineWidth(.85);c.line(x,846-y,x2,846-y2)
def pic(path,x,y,w,h):
 img=ImageReader(path);a,b=img.getSize();scale=max(w/a,h/b)
 c.saveState();clip=c.beginPath();clip.rect(x,846-y-h,w,h);c.clipPath(clip,stroke=0)
 c.drawImage(img,x+(w-a*scale)/2,846-y-h+(h-b*scale)/2,a*scale,b*scale)
 c.restoreState()
def base(i,title):
 rect(0,0,600,846,pale)
 c.bookmarkPage(str(i));c.addOutlineEntry(title,str(i))
 t(38,31,'WarmSeatAI',15,'T',green);t(147,30,'/    SHAADI SEATING SOLVER',8.5,'B',gold)
 t(486,30,'WINTER HACKS',9,'B',green)
 line(38,796,562,796)
 t(38,819,'Open live planner',10,'B',green);t(135,819,'main.d2oy1l8w463155.amplifyapp.com',9.5,'R',gold)
 c.linkURL(url,(36,18,338,44))
 t(526,819,'0%d  /  04'%i,9,'B',green)
base(1,"The wedding and the solution")
pic('frontend/public/kashmir.webp',0,48,600,176)
rect(0,224,600,3,sand)
t(38,258,'GULMARG, KASHMIR     /     THE WEDDING SCENARIO',9,'B',gold)
t(38,300,'Three more guests. Who has to move?',28.4,'T',green)
p(38,328,520,'We built WarmSeatAI for wedding planners, families and venue teams who need to seat a crowd and handle last-minute replies without losing the plan they approved.',12.3,17)
def sec(y,n,title,body):
 line(38,y-19,562,y-19)
 t(38,y,n,10,'B',gold)
 t(38,y+21,title,15,'T',green)
 p(179,y,382,body,11.3,16)
sec(390,'01','The problem','In Gulmarg, 400 guests share 48 tables. Only three tables have heating. The planner needs to keep grandparents away from the draught, leave room for wheelchair users and seat two uncles apart. Then the Chopras call. Three more relatives can come.')
sec(486,'02','Our solution','The planner imports the guest list, marks warm and accessible tables and sets family rules. WarmSeatAI proposes a layout and explains each assignment in a 3D hall. When a family replies through its private link, the planner can compare a new draft with the approved chart before accepting any moves.')
sec(597,'03','Where AWS fits','AWS Amplify serves the site. Amazon Cognito signs planners in. API Gateway and Lambda process family replies. Step Functions coordinates the seating search and an independent rule check. DynamoDB keeps the approved chart and the new draft side by side.')
rect(38,675,524,99,green,11)
t(55,695,'AWS DEMO RESULTS    /    FICTIONAL GUEST LIST',8.8,'B',sand)
for x,a,b in [(55,'403','guests seated'),(166,'0','guests moved'),(331,'8 of 8','wheelchair users at'),(461,'0 of 40','elders in the')]:
 t(x,730,a,24,'T',white);t(x,750,b,9.7,'R',white)
t(55,764,'after 3 joined',9.7,'R',white);t(166,764,'of 400 already seated',9.7,'R',white);t(331,764,'accessible tables',9.7,'R',white);t(461,764,'draught',9.7,'R',white)
c.showPage()
def header(i,section,title,intro):
 base(i,section)
 line(38,48,562,48)
 t(38,75,section.upper(),9,'B',gold)
 t(38,113,title,27,'T',green)
 p(38,140,521,intro,11.8,16)
def item(y,num,heading,body):
 t(38,y,num,10,'B',gold)
 t(68,y,heading,13,'B',green)
 p(68,y+19,491,body,11.2,15.5)
header(2,'The planner’s workflow','When the family calls back','One member of the Chopra family already has a seat. Their invitation lists four people. When everyone accepts, the planner needs three more places, not four.')
# Show the actual hall and the access selector at a readable scale.
c.saveState()
clip=c.beginPath();clip.rect(38,846-450,321,267);c.clipPath(clip,stroke=0)
c.drawImage('docs/screenshots/release-route.jpg',38-283*.402,846-183-(900-57)*.402,width=1440*.402,height=900*.402)
c.restoreState()
rect(359,183,203,267,green)
t(375,209,'READ THE HALL',9,'B',sand)
for y,a,b in [(237,'Thermal view','Orange marks warm tables. Blue marks the draught. Grey indicates neutral tables.'),(317,'Wheelchair access','Select an accessible table to preview an entrance route and turning circle.'),(396,'Check on site','Zones and clearances are estimates. Confirm them with the venue team.')]:
 t(375,y,a,12,'B',white)
 p(375,y+16,173,b,10.3,13.4,white)
item(482,'01','Get the right reply','Open Share RSVP link and check the names in the household. Copy its private link or draft an email. The family can confirm attendance and request wheelchair access on a phone without a planner account.')
item(569,'02','Find space before promising a table','The activity feed checks for updates every eight seconds. In Thermal, set the party size to three and filter for wheelchair access if needed. Two tables with two free places each cannot seat a group of three together.')
item(656,'03','Review the changes before printing','Run Create plan. Compare new arrivals, departures and moves against the approved chart. If a guest needs a different table, drag them on the floor map. The server checks the move before saving a new draft.')
rect(38,728,524,51,'#efe9db',6)
t(51,749,'At the door',11,'B',green)
p(136,748,411,'Approve the chosen draft, export the chart and use Arrivals to check people in. Staff can look up each guest by name and direct them to their table.',10.4,14)
c.showPage()
header(3,'The seating algorithm','How the solver chooses a table','Some requests are binding. Others compete for limited space. The Python solver first finds legal placements, then tries to improve comfort and keep existing guests at their tables.')
item(198,'01','Turn guest records into groups','The input adapter reads confirmed guests, table capacities, rules and the approved chart. A union-find algorithm joins overlapping groups. If A must sit with B and B with C, all three need places at the same table.')
item(283,'02','Rule out impossible choices','The solver checks capacity, wheelchair compatibility, locked assignments and mandatory separation. It tries locked and returning groups first, then prioritises groups with fewer options, including wheelchair users.')
rect(38,347,524,161,green,9)
t(53,368,'WORKED EXAMPLE    /    THREE PEOPLE WHO MUST SIT TOGETHER',9,'B',sand)
t(53,389,'One guest uses a wheelchair. One prefers warmth. All other rules allow these tables.',10.7,'R',white)
for x,s in [(53,'Table'),(144,'Free places'),(231,'Accessible'),(321,'Decision')]:t(x,415,s,9.7,'B',sand)
for y,a,b,d,e in [(438,'A   Warm','2','Yes','Too few places for the group'),(462,'B   Warm','4','No','Fails the wheelchair rule'),(486,'C   Neutral','3','Yes','Fits all three and meets the rules')]:
 line(53,y-15,547,y-15,'#41645b')
 for x,s in [(53,a),(144,b),(231,d),(321,e)]:t(x,y,s,10.5,'R',white)
item(539,'03','Repair tight fits and improve the draft','If no table fits, the solver tries moving one or two other groups to make space. Simulated annealing then explores legal moves and swaps. It can accept a temporary setback to find a better arrangement, while retaining the best plan found.')
item(626,'04','Rank the results and check every assignment','The solver compares elders in draughts first, then the cost of moving returning guests, then other costs such as splitting a household. An independent validator checks every assignment against the original rules before the app saves a draft.')
line(38,702,562,702)
t(38,724,'Why the dashboard showed 100% stability',14,'T',green)
p(38,745,520,'All 400 returning guests kept their tables. The three new arrivals had no earlier table to compare. A tighter room could require moves. The search is time-limited, so a valid plan may still have room for improvement.',11,15)
c.showPage()
base(4,'AWS architecture and integration')
line(38,48,562,48)
t(38,88,'How AWS connects the two workflows',28,'T',green)
p(38,115,520,'A family can change its attendance. The planner decides when to recalculate seats and approve the result. Two API paths keep those responsibilities separate.',11.8,16)
rect(38,156,524,305,green,11)
def node(x,y,w,a,b):
 rect(x,y,w,47,'#205247',5)
 t(x+w/2,y+19,a,11.2,'B',sand,True)
 t(x+w/2,y+35,b,9.7,'R',white,True)
def arrow(x,y):
 line(x,y,x,y+14,sand);line(x-3,y+10,x,y+14,sand);line(x+3,y+10,x,y+14,sand)
node(53,171,494,'AWS Amplify Hosting','Next.js planner and household RSVP pages')
for x in [173,427]:
 for y in [218,281,344]:arrow(x,y)
node(53,234,240,'Planner API Gateway','Cognito sign-in and wedding access checks')
node(307,234,240,'Public API Gateway','Private invitation for one household')
node(53,297,240,'Planner Lambda','Starts a run when the planner requests it')
node(307,297,240,'RSVP Lambda','Checks household members and saves replies')
node(53,360,240,'Step Functions + worker Lambda','Solve, validate, compare and save a draft')
node(307,360,240,'EventBridge + notifier Lambda','Add the reply to the planner’s activity feed')
t(55,430,'Amazon DynamoDB',10,'B',sand);t(55,445,'Guests, rules, approvals and plan history',9.6,'R',white)
t(311,430,'Amazon S3',10,'B',sand);t(311,445,'Private snapshots, CSV and PDF downloads',9.6,'R',white)
t(38,497,'From the web app to the Python solver',19,'T',green)
p(38,522,522,'The Next.js planner sends a request through API Gateway. The planner Lambda starts a Step Functions workflow. A worker Lambda runs the same Python modules used in local development. Each stage passes a reference to the next stage so the guest list can stay in private storage.',11.2,15.5)
for i,a in enumerate(['Load data','Check inputs','Solve','Verify rules','Compare','Save draft']):
 x=38+i*89
 rect(x,588,78,31,'#eae5d7',4)
 t(x+39,608,a,9.1,'B',green,True)
 if i<5:t(x+83,608,'›',13,'B',gold,True)
p(38,646,522,'DynamoDB retains the original approval while the planner reviews the proposed changes. The browser uses the saved assignments to draw the Three.js hall and floor map. Staff can download the CSV or PDF through a temporary S3 link.',11.2,15.5)
line(38,701,562,701)
t(38,725,'What we verified on AWS',14,'T',green)
p(38,746,523,'The Gulmarg demo used a synthetic planner, the deployed Lambda functions and the public RSVP API. We confirmed the 403-person draft, the earlier approval, the activity update and both exports. The project also passed 37 backend tests, 24 frontend tests and 17 AWS checks.',10.8,15)
c.showPage()
c.save()
