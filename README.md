# Historyline

A browser app for seeing how historical events, people and epochs line up in time.

- **Timeline:** epochs, events (on one date or over a span) and people, on a zoomable time axis. Lanes can be arranged by type, region or theme, reordered and hidden. Select an entry to see what else was going on.
- **Adding entries:** search Wikidata, pick from a starter set, or enter your own. Dates can be as exact as you know them: `14 July 1789`, `May 1453`, `44 BC`, `c. 1350`.
- **Create with AI:** describe a topic, copy the prompt into any AI chatbot and paste its reply back. It opens as an unsaved draft to check and refine. The app itself never contacts an AI, so this needs no account or key.
- **Further reading:** selecting an entry shows an introduction from Wikipedia. *Read more* opens the whole article next to the timeline, where links to other articles open too, and what they are about can be added. If the wrong article was found, choose another; the choice is saved with the timeline.
- **Related:** an entry's *Related* list suggests connected events, people and epochs to add, from the links in its Wikipedia article and its relations in Wikidata.
- **Links to a view:** the link button copies a link to the saved timeline as it is shown: its lanes, hidden lanes, the years on screen and the selected entry. The view is in the link, so the saved timeline is unchanged, and links work for timelines you can’t change too. Changing the view isn’t a change to save; saving keeps it as the timeline’s starting view.
- **Perspective with AI:** with a timeline open, *Create with AI* can ask for perspective instead: a prompt with the timeline’s entries asks for what else was going on elsewhere at the same time, beyond rulers and wars. The reply’s entries are added to the open timeline with the theme “Perspective”, marked as drafted by AI.
- **Meanwhile:** a collection of who ruled major realms and which major wars were fought, from about 1450 to 1900, to set a timeline in its wider world. Wars are listed under the regions where they were fought. Browse it for the period on screen, the whole timeline or the selected entry, filter it by region, search it, and add rulers one at a time or a whole realm at once. It comes from `data/meanwhile.json`, which `python3 scripts/meanwhile.py` rebuilds from Wikidata; look over the changes before committing them.
- **Keyboard:** press `?` for the list of shortcuts.
- **Saving:** timelines are saved online in Supabase and are public. Only the browser that created a timeline can change or delete it; anyone else can save a copy.

## Running it

It is plain HTML, CSS and JavaScript modules, with no build step. Serve the folder with any static file server, for example:

```sh
python3 -m http.server 8000
```

then open http://localhost:8000. Logic tests run in the browser at http://localhost:8000/tests/.

## Storage

Timelines are stored in a Supabase table; `js/config.js` holds the project URL and its publishable key, which are public by design. The table and its access rules are in `supabase/schema.sql`: run it in the Supabase SQL Editor to set up a new project.

The same file sets up a view counter: each time someone opens a saved timeline, its count for the day goes up by one. Each browser counts a timeline at most once a day, and the browser that created it isn't counted. Only counts are stored, never who viewed. The Timelines page shows each timeline's total; the counts per day stay private, and you can see them in the SQL Editor with the query in `supabase/schema.sql`.
