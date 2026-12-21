SMALL GROUP ROTATION MANAGER
Version 1.0.0
======================================================================

An offline application for planning and running small-group
rotations: students, groups, stations, automatic rotation scheduling,
a weekly planner, a live classroom timer and display, participation
records and printable reports.

For the full guide, open USER-GUIDE.pdf. For a one-page introduction,
open START-HERE.pdf.


WHAT IS IN THIS FOLDER
----------------------------------------------------------------------
  SmallGroupRotationManager.html    The application. Open this file.
  START-HERE.pdf                    One-page introduction.
  USER-GUIDE.pdf                    Complete user guide.
  README.txt                        This file.
  PRIVACY-AND-LICENSE.txt           Privacy, license, third-party notices.
  SAMPLE-DATA.json                  Optional sample backup (fictional).
  CHANGELOG.txt                     Version history.


INSTALLING
----------------------------------------------------------------------
There is nothing to install and no account to create.

  1. Unzip the download.
       Windows: right-click the ZIP file > Extract All.
       Mac: double-click the ZIP file.
     Do not open the application from inside the ZIP preview.
  2. Move the extracted folder somewhere permanent, such as Documents.


OPENING THE APPLICATION
----------------------------------------------------------------------
  1. Right-click SmallGroupRotationManager.html > Open with >
     Google Chrome or Microsoft Edge. (If one of them is your default
     browser, just double-click the file.)
  2. Bookmark the page (Ctrl + D, or Cmd + D on a Mac).
  3. On first use, choose "Start with my own class" or
     "Explore with sample data". You can skip the welcome tour.


SUPPORTED BROWSERS
----------------------------------------------------------------------
  Supported:     Google Chrome and Microsoft Edge (current versions)
                 on Windows and macOS.
  Not supported: Firefox, Safari and other browsers.
  Not tested:    Chromebooks, tablets and phones.


WORKING OFFLINE
----------------------------------------------------------------------
The application is a single self-contained file. It loads nothing from
the internet and works with no connection at all. It never sends your
information anywhere.


WHERE YOUR RECORDS ARE KEPT
----------------------------------------------------------------------
Every change is saved automatically inside the browser on this
computer (the browser's IndexedDB database, plus a small recovery copy).

  - Records belong to the BROWSER, not to the application file. Use the
    same browser and browser profile each time. Records saved in Chrome
    do not appear in Edge or on another computer.
  - Moving or renaming the application file does not affect records.
  - Clearing browsing data ("cookies and other site data") ERASES
    records. Private, incognito and guest windows do not keep records.


BACKUPS (PLEASE READ)
----------------------------------------------------------------------
Download a backup regularly:

  Settings > Data & backups > Download backup file

The backup is a .json file in your Downloads folder, named like
SGRM-Backup-2026-09-15-1530.json. Move it to a safe location approved
by your school. The top bar shows when a backup is due.

To restore: Settings > Data & backups > Choose backup file. The file is
checked before anything changes. "Add missing records" never changes
existing records. "Replace all records" asks you to type REPLACE, and
"Undo last restore" puts your previous records back.

To move to a new computer or browser: download a backup, copy this
folder and the backup file to the new computer, open the application
in Chrome or Edge, and restore the backup.

CSV exports of students, schedules and session history are also
available in Settings > Data & backups.


TROUBLESHOOTING
----------------------------------------------------------------------
My records are missing
  Open the application in the same browser and profile as before, not
  in a private window. If browser data was cleared, the application may
  offer a recovery copy when it opens; otherwise restore your latest
  backup.

"Local storage is not available"
  The browser is blocking storage. Use a normal Chrome or Edge window
  and check that the browser does not block site data or clear it on
  exit.

The file opens in the wrong program
  Right-click > Open with > Chrome or Edge.

A blank page appears
  Make sure the folder was extracted from the ZIP and that JavaScript
  is allowed, then open the file in Chrome or Edge again.

The scheduler says no schedule can meet every required rule
  Read the explanation under the Schedule step: it names the groups,
  stations and times involved and lists changes that were tested and
  would work (for example making one rule "preferred").

The timer makes no sound
  Turn Sound on in Live Rotations and check the computer's volume.
  Browsers play sound only after you click something on the page.

Printouts have extra headers or the wrong size
  In the print dialog: More settings > turn off Headers and footers,
  Paper size Letter, turn on Background graphics. Choose "Save as PDF"
  as the destination to create a PDF.

A backup will not restore
  Use an unedited Small Group Rotation Manager backup (.json). The
  on-screen message explains the problem. Try an earlier backup.

Records disappear when I sign out of a school computer
  Some managed computers clear browser data on sign-out. Restore your
  backup at the start of each session and download a new backup before
  signing out, or ask your IT team.


PRIVACY
----------------------------------------------------------------------
No accounts, no cloud, no analytics, no tracking and no network
connections. All records stay in your browser on your computer. Follow
your school or district's policies for student information; the
application makes no claims of compliance with any privacy law or
regulation. See PRIVACY-AND-LICENSE.txt.


LICENSE
----------------------------------------------------------------------
Single-user license: one purchaser may use the application on the
computers they use for their own teaching work. Do not share, resell or
upload the application. Full terms and third-party open-source notices
are in PRIVACY-AND-LICENSE.txt.
