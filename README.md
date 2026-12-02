# India map: AOP potential vs JSW One (Vercel)

A website anyone with the link can open (no login), so share the link only with your team.

The map reads the **AOP base file** (`Construct_Potential_Map AOP Base file`, CSV or Excel). It shows, by state:
- market potential by FY
- JSW One volume
- JSW One share
- growth
- upcoming projects (Projects Today)
- monthly JSW One volume by region

## Where the data comes from
The site checks these sources in order:

1. **OneDrive folder (Microsoft Graph).** Picks the **newest** `.csv` / `.xlsx` in the folder automatically. Needs IT to create an Azure app (see below).
2. **OneDrive file link.** One fixed file shared as "Anyone with the link can view". To update, you replace that same file.
3. **GitHub copy:** `data/aop_data.csv`. Used if OneDrive isn't set up or can't be read. The yellow banner on the site tells you which source it used.

New data shows up on the site within about 5 minutes. Change this with the `DATA_CACHE_SECONDS` setting.

### Rules for the sheet
- Keep the header row `Region | State | State name | FY … | … | Volume | Count | FY …`, with the group labels **Market Potential**, **Project today …** and **JSW One** in the row above it.
- New FY columns, new states and new months are picked up automatically.
- Keep the **State mapping** block. It tells the map that APTS = Andhra Pradesh + Telangana.
- Units: market potential and project volume are in **million tonnes**. JSW One volume is in **tonnes**.

## Option A: one file link (no IT needed)
1. In OneDrive, open the folder, click **…** next to the file, then **Share**, and set it to **Anyone with the link can view**. Then **Copy link**.
   - If "Anyone" is greyed out, JSW's IT has blocked public links. Use Option B.
2. In Vercel, go to **Project → Settings → Environment Variables**. Add `ONEDRIVE_FILE_URL` = the copied link (Production + Preview), then **Save**.
3. Go to **Deployments → … → Redeploy**.
4. **To update the data later:** upload the new sheet with the **same file name** and choose **Replace**. The link stays the same. If you add a file with a different name, the site will not see it.

## Option B: the whole folder, newest file wins (needs IT once)
Ask IT to do this in Azure (Entra ID):
- Register an app.
- Add a client secret.
- Give it the Microsoft Graph **application** permission `Files.Read.All` and grant **admin consent**.

Then add these in Vercel:

| Name | Value |
|---|---|
| `MS_TENANT_ID` | Directory (tenant) ID |
| `MS_CLIENT_ID` | Application (client) ID |
| `MS_CLIENT_SECRET` | the client secret value |
| `ONEDRIVE_USER` | `saloni.shaw@jsw.in` (the OneDrive owner's email) |
| `ONEDRIVE_FOLDER` | folder path inside "My files", e.g. `Map website` |

Redeploy. After that, just drop new sheets into the folder.

## Ask Claude (optional)
In Vercel, go to **Settings → Environment Variables** and add `ANTHROPIC_API_KEY`, then **Redeploy**. Anyone with the link can use it, and the cost goes to your API account.

## Files
- `app/api/data/route.js`: loads the sheet (OneDrive first, then the GitHub copy) and returns JSON
- `lib/dataSource.js`: OneDrive link and Microsoft Graph download
- `lib/parseAop.js`: reads the AOP sheet layout
- `lib/mapEngine.js`: map, tooltip, region filter, FY, metrics, ranking, monthly chart, Ask Claude
- `data/aop_data.csv`: fallback copy of the sheet
- `public/geo/india.json`: India state boundaries
