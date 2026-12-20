# WarmSeatAI | Shaadi Seating Solver

[Four-page PDF](WarmSeatAI.pdf) · [Open the planner](https://main.d2oy1l8w463155.amplifyapp.com/) · [Watch the 2 minute 14 second demo](WarmSeatAI-demo.mp4)

We built WarmSeatAI for the wedding planner who gets a call just after printing the seating chart. Three more relatives are coming. Can they join the reception without sending everyone back to the seating board?

In our Gulmarg example, 400 guests share a hall with only three heated tables. The planner can find a grandparent by name, see which tables are draughty, check wheelchair access and keep two uncles apart. Families reply through private links. The planner reviews who would move before approving a new chart.

AWS Amplify serves the planner. Cognito handles sign-in. API Gateway and Lambda process guest changes, and Step Functions coordinates the seating search and an independent check. DynamoDB keeps the approved chart and each new draft. EventBridge delivers RSVP updates to the activity feed, and private S3 downloads give staff a printable plan.

In our AWS run, all eight wheelchair users had accessible tables and none of the 40 elders sat in the draught. When three relatives confirmed, all 400 returning guests kept their tables. That result depends on the available space and rules.

The demo is a narrated sequence of local browser screenshots with synthetic speech. The [release record](AWS_RELEASE.md) describes the independent AWS checks.
