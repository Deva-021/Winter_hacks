# WarmSeatAI demo guide

[Start the live wedding](https://main.d2oy1l8w463155.amplifyapp.com/) · [Project report](PROJECT_REPORT.md) · [Release checks](AWS_RELEASE.md)

## Show the hard part

1. Select **Enter the wedding**. Sound is optional. Skip the 12-second entrance with Escape or **Skip intro**. Use **Replay entrance** on a repeat visit.
2. Choose **Winter demos** and **Sign in**. The hosted sign-in page offers **Sign up** for a new planner. Use an email address you can verify. This is a wedding planner account. AWS Console access is unnecessary.
3. Pick **Gulmarg palace** to create a separate, fictional 400-guest wedding. If a wedding is already open, expand **Create a separate winter demo**. Wait for **Review seating plan**. The dashboard polls for the finished job.
4. Select **Thermal**. The three orange tables are warm. Blue marks the draught. Check available space for a party of three, then require wheelchair access. Inspect the matching tables. Click a guest for their assignment. Search Rajesh Malhotra and Suresh Malhotra to compare their tables.
5. Open **Review seating plan** and approve. From **Share RSVP link**, copy and open the Chopra household invitation with one confirmed member and three awaiting replies. Confirm all four. Keep invitation URLs private.
6. Use **Create plan** to run another optimisation. Compare version 2 with the approved version. In the AWS run, three people joined and nobody changed tables. Review the draft before approving. Downloads prefer the approved version, so approve the new version before exporting the final guest list.
7. Return to **Command center** and create **Srinagar glasshouse**. Compare how many elders can use warm seats when 13 tables are heated. The wedding selector switches between the two saved events.

![Thermal view from the local browser check](screenshots/gulmarg-thermal.jpg)

## Run privately on Windows

From the project root, use two terminals. Start the local Python adapter in the first.

```powershell
py -3.12 scripts/local_server.py
```

In the second, start the development build with the default local configuration.

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Visit [localhost](http://localhost:3000). The local identity uses a private JSON file under `backend/.local`. It does not sync to DynamoDB. Keep the development server on a trusted machine. For AWS deployments follow [the deployment guide](DEPLOY_FROM_ZERO.md).
