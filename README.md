# Historyline

A browser app for seeing how historical events, people and epochs line up in time.

- **Timeline:** epochs, events (on one date or over a span) and people, on a zoomable time axis. Lanes can be arranged by type, region or theme, reordered and hidden. Select an entry to see what else was going on.
- **Adding entries:** search Wikidata, pick from a starter set, or enter your own. Dates can be as exact as you know them: `14 July 1789`, `May 1453`, `44 BC`, `c. 1350`.
- **Create with AI:** describe a topic, copy the prompt into any AI chatbot and paste its reply back. It opens as an unsaved draft to check and refine. The app itself never contacts an AI, so this needs no account or key.
- **Further reading:** selecting an entry shows an introduction from Wikipedia. *Read more* opens the whole article next to the timeline, where links to other articles open too, and what they are about can be added. If the wrong article was found, choose another; the choice is saved with the timeline.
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
