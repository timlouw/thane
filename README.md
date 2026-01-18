# WCF - Web Component Framework

A lightweight compiled web component framework with reactive signals.

## Installation

```bash
npm install wcf
# or
bun add wcf
```

## CLI Usage

### Commands

```bash
# Development server with hot reload
wcf dev

# Build for development
wcf build

# Build for production
wcf build --prod

# Build and serve
wcf serve

# Production build with gzip
wcf serve --prod --gzip
```

### Options

| Option | Alias | Description | Default |
|--------|-------|-------------|---------|
| `--prod` | `-p` | Production build | `false` |
| `--gzip` | | Enable gzip compression | `false` |
| `--app <name>` | | Application name | `client` |
| `--entry <path>` | | Custom entry point | `./src/main.ts` |
| `--out <dir>` | | Output directory | `./dist` |
| `--assets <dir>` | | Assets directory | `./src/assets` |
| `--html <path>` | | HTML template | `./index.html` |
| `--debug-tap` | | Write intermediate files | `false` |
| `--help` | `-h` | Show help | |
| `--version` | `-v` | Show version | |

## Project Structure

```
my-app/
├── index.html              # HTML template
├── src/
│   ├── main.ts            # Entry point
│   ├── assets/
│   │   └── global.css     # Global styles
│   ├── pages/
│   │   └── landing.ts     # Page components
│   └── components/
│       └── my-element.ts  # Component
└── package.json
```

## Quick Start

### index.html

```html
<!doctype html>
<html lang="en">
  <head>
    <title>My App</title>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <script type="module" src="MAIN_JS_FILE_PLACEHOLDER"></script>
  </head>
  <body></body>
</html>
```

### src/main.ts

```typescript
import globalStyles from './assets/global.css';
import { mount } from 'wcf/compiler';
import { AppComponent } from './pages/landing.js';

mount(AppComponent, {
  styles: [globalStyles],
});
```

### src/pages/landing.ts

```typescript
import { Component, registerComponent } from 'wcf';

export const AppComponent = registerComponent(
  { selector: 'app-root', type: 'page' },
  class extends Component {
    render = () => {
      return html`<h1>Hello WCF!</h1>`;
    };

    static styles = css`
      h1 { color: blue; }
    `;
  },
);
```

### src/components/counter.ts

```typescript
import { Component, registerComponent, signal } from 'wcf';

export const CounterComponent = registerComponent(
  { selector: 'app-counter', type: 'component' },
  class extends Component {
    private _count = signal(0);

    render = () => {
      return html`
        <button @click=${() => this._count(this._count() + 1)}>
          Count: ${this._count()}
        </button>
      `;
    };

    static styles = css`
      button { padding: 8px 16px; }
    `;
  },
);
```

## Development Scripts (Library Development)

```bash
# Compile TypeScript
npm run build

# Run tests
npm test

# Format code
npm run format
```

## License

MIT