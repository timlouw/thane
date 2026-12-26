# Contributing to Thane

Thanks for your interest in contributing! This guide covers everything you need.

## Quick Links

| Guide | Description |
|:------|:------------|
| [Setup](setup.md) | Prerequisites, clone, install, and build |
| [Testing](testing.md) | Unit tests, E2E browser tests, formatting |
| [Architecture](architecture.md) | Project structure, compiler/runtime overview |
| [Contracts](contracts.md) | Compiler ↔ runtime contract policy and workflow |

## Development Workflow

1. Create a feature branch from `master`.
2. Make your changes.
3. Run `bun run verify`: the format check, the build, the example apps, the unit tests and the browser tests
   ([Testing](testing.md)). A pull request is checked with the same command.
4. Open a pull request against `master`.

## Reporting Issues

Use the [GitHub issue tracker](https://github.com/thanejs/thane/issues) to report bugs or request features. Include reproduction steps and the Thane version when filing bugs.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](../../LICENSE).
