# India TMT Potential (Vercel)

Password-protected map + dashboard for the central team. Password: `centralteam`
(change it any time with the `SITE_PASSWORD` setting in Vercel; everyone is then signed out).

## Data
The site reads **one Excel file in the data template format** (`India_TMT_Potential_Data_Template.xlsx`).
Tabs: States · Districts · Market_Potential · Opportunity · Sales · Customers · Projects · Sellers · JSW_Plants · Lists.
Rules are on the README tab inside the template. Anything not filled shows as "—" on the site; every filter and card stays.

The site takes the data from the first of these that works:
1. **The file uploaded on the website** (button "Upload datasheet", top right) – needs Vercel Blob, see below.
2. **OneDrive** – optional (`ONEDRIVE_FILE_URL`, or the Microsoft Graph settings in `lib/dataSource.js`).
3. **GitHub copy** – `data/aop_data.xlsx`.

## Switch on "Upload datasheet" (one time, ~2 minutes)
1. Vercel → your project → **Storage** → **Create** → **Blob** → name it (e.g. `datasheets`) → choose **Private** → **Create**.
2. **Connect** it to this project (all environments). Vercel adds `BLOB_READ_WRITE_TOKEN` automatically.
3. **Deployments → … → Redeploy.**
Upload checks the file first; if it is not the template, it is rejected and the current data stays.

## What is where
- `middleware.js`, `lib/auth.js`, `app/login`, `app/api/login`, `app/api/logout` – password gate
- `app/api/data/route.js` – loads the datasheet (upload → OneDrive → GitHub)
- `app/api/upload/route.js`, `app/api/upload/commit/route.js` – upload + check
- `lib/parseTemplate.js` – reads the template tabs
- `lib/mapEngine.js` – map (state → district zoom, clusters, pins), filters, cards, tabs, customer list
- `public/geo/india.json` – state + district boundaries (current district names)

## Optional settings (Vercel → Settings → Environment Variables)
| Name | What |
|---|---|
| `SITE_PASSWORD` | website password (default `centralteam`) |
| `SESSION_SECRET` | any long random text – makes the sign-in cookie harder to guess |
| `ANTHROPIC_API_KEY` | switches on "Ask Claude" |
| `ONEDRIVE_FILE_URL` | OneDrive "Anyone with the link" file link, if you want OneDrive instead of upload |

Keep the GitHub repo **private**: the datasheet has customer names and GSTs.
