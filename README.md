# Nemu modern frontend v5

Open `index.html` through a local/static web server or deploy the folder to GitHub Pages. The frontend summarizes instructions instead of copying the whole message.

## Integration
Replace the current interpreter call with `understandInstruction(text)`. Render `result.tasks` and map each accepted task into the existing Nemu save function. The demo Create button stores the accepted task in localStorage; replace that line with the repository save function.

## Test
`npm test`
