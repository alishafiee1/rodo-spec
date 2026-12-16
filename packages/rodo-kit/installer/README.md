# Windows installer (rodo-setup)

**What it is:** a double-click tool for a Windows PC that is not set up for development.

- `rodo-setup.bat` is the file the user double-clicks. It only starts the script below and keeps the window open at the end.
- `rodo-setup.ps1` does the work: it checks Windows, Node.js 20+, Git and the `rodo` command. It installs what is missing with `winget` (Windows' own installer tool), and writes a report to `%USERPROFILE%\rodo-setup-report.txt`.

**What it does not do:** it does not update itself and does not send the report anywhere. The user sends the report by hand. A self-updating script would download and run new code on the client's PC without anyone checking it, so we do not do it.

## Test it (on Windows, in PowerShell)

Run the script in a PowerShell window opened in this folder:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\rodo-setup.ps1
```

To test the "tools missing" path, run it with a PATH that has no Node.js or Git (the report shows `MISSING` and `FAIL`).

## Change it

- Keep the messages in plain English: Windows PowerShell 5.1 reads a script without a BOM as ANSI, and Persian text can break.
- Bump `$InstallerVersion` in `rodo-setup.ps1` when the behaviour changes, so reports show which version ran.
- Test on Windows PowerShell 5.1 (the one that ships with Windows), not only on PowerShell 7.

## Where the user gets it

The two files are published by the team through the download link in the RODO app (see the reminder card for this link). They are not part of the npm package.
