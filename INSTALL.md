# Model Risk Gate - install and test

**[Install Model Risk Gate (Jira + Confluence)](https://developer.atlassian.com/console/install/426a883d-ab2a-4a14-ab2d-d629e6ee0fc1?signature=AYABeKWDP5wWD2DF8UfhDAex%2F4cAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBUvxhJUBzKQ3H6tBbEPjxUQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDGBzej4QUNKHfg2HuQIBEIA7tc436GslB470XJ434CinJZgq9FRmzLd4CrO3w1Owr33j%2BB%2FHXSxCB%2Bj8tuQaGzF0bUaeB8xK6NUlQlYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgHbMxRpc5wygLDjf9RRIvlqAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMn41dGIX4Iptry7LzAgEQgDvw9PQ7im3PjwlMZ1PIOxLf57xtI5b2hE9s7Fdq8lYGmtciGOFBESNEz6yuH1yNmY%2BSBKWBtT5LIu2trAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAe%2BTSqA9lNjxg57xClMK3c4AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwH4i%2BD362idK5q4QwCARCAO7YpTusg1mylbYBV2fOI9AgJjvzhjVDh%2F3Mhyt1uBp9EXuGmlFviaA9OWXulnvOqfac%2FUveYknZW50toAgAAAAAMAAAQAAAAAAAAAAAAAAAAACOb1qr2ZaVMp13QCPbhPZD%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADL5Ez%2FFi4OVwiurk19SRyuaEmJkVm5H9yaXGK3jQw1FM%2BA0DWwt%2Fmj8u7pr%2Fakpo0g1I84sVnRT6RvgmwrvCr9wRSg%3D&product=jira&product=confluence)**

Demo video (2:18): https://youtu.be/4_Scs5ITwDU

1. Open the install link, pick your site and click **Install**. An organization admin is needed, because the app
   reads Teamwork Graph (users and teams). The link installs on Jira and Confluence together; if your site lists
   only Jira, open the link again and choose Confluence.
2. Jira **Settings > Apps > Model Risk Gate setup and policy > Set up with synthetic demo data**. It creates 20
   fictional models (19 active, 1 retired). If the key `MRM` is taken, setup stops and asks for another key; it
   changes nothing of yours.
3. Open **MRM-1** and choose **Approve**. Refused, with the open finding named.
4. Happy path: open **Credit Underwriting Gradient Boosting Model** and **Approve**. Refused: no impact assessment.
   Paste any page URL into *AI Impact Assessment* and approve again. It passes, and the panel shows an approval record.
5. **Gate policy** tab: set *Open Medium-severity finding* to **Block approval**, **Preview impact**, **Save policy**.
6. Shared-team refusal (needs a second user): put yourself and that user in one Atlassian team. On *Client Email
   Reply Assistant (GenAI)* set *Model Owner (User)* to them, expand the *Model risk gate* panel, then **Approve**.
   Refused, naming the team.
7. MCP: admin.atlassian.com **> Apps > Sites > your site > Connected apps > Model Risk Gate > Tools > Enable tools**,
   then, in any MCP client (e.g. Cursor, VS Code, Zed), add a remote HTTP MCP server named
   `model-risk-gate` with this URL and log in when the client asks:

   ```
   https://mcp.atlassian.com/forge/426a883d-ab2a-4a14-ab2d-d629e6ee0fc1
   ```

All data is synthetic. Privacy policy: [PRIVACY.md](PRIVACY.md)
