# Workspace navigation

The workspace toolbar owns the page title. Lists begin with their filters and
actions, followed by records. Do not wrap an entire page in a second titled card.
Record names and headings for distinct subsections remain useful; they must not
repeat the page title. Cards are reserved for records or distinct content groups.

## Navigation review

| Finding | Resulting flow |
| --- | --- |
| Opponent clubs and teams were hidden behind Games → opponent master data. | Main menu → Vereine / Teams → club → teams. The directory loads independently from games and competitions. |
| Seasons were hidden under Settings even though they are part of competition planning. | Main menu → Seasons. Existing settings history still resolves. |
| The toolbar, decorative page header and full-page list card repeated the same title. | One toolbar title, then actions and content. Competitions, seasons, statistics settings and full-page roster/history/directory wrappers follow the same rule. |
| Moving the opponent directory could strand existing browser history entries. | Old Games/opponent entries normalize to the new directory; list/detail Back and Forward remain in the workspace. |

Own teams remain under Teams, with their dashboard, statistics and players.
Vereine / Teams manages this club's external opponents, preserving the existing
tenant permissions and data model. Competitions own season editions and their
participant lists. Games owns scheduling, scores and game statistics. Settings
retains club configuration, statistic fields, federation rules and approvals.

These changes alter navigation and presentation, not record ownership, grants,
publication or imported data. The parked data import is a separate operation.

## Club and team details

The back action precedes the club title. A pencil beside the title switches the
name itself to a borderless inline input, with Save/Cancel at the same position.
Club actions do not appear in the team section. The Teams heading has one add
icon. Team rows are clickable Ionic items with detail chevrons and open a full
screen Ionic modal with its own header, back action and Save action. The modal
edits the team name, optional age group and active status. New teams use the same
dialog. Browser Back/Forward restores the team dialog within its club.

The workspace toolbar is the only explicit refresh action. It reloads the
current workspace view; per-component refresh links are removed. Opponent team
age groups are sport-scoped through composite database foreign keys and use the
same HTTP/MCP write contracts and tenant authorization. Older callers that omit
the new age field preserve the existing classification.
