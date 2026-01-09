# Starters Documentation

## Overview

Starters are pre-configured project templates that allow users to bootstrap new projects quickly. Instead of starting with a blank canvas or a generic "Hello World" application, users can choose from a variety of starters tailored to specific use cases (e.g., Landing Pages, Dashboards, Games).

## Why are Starters Important?

1.  **AI Efficiency & Context**: This is the primary driver. It is significantly easier and more reliable for an AI agent to **iterate** on existing, working code than to hallucinate a complex folder structure and file system from scratch. Providing a starter gives the AI immediate context, a defined tech stack, and a working baseline, drastically reducing errors during the initial generation phase.
2.  **Speed**: Starters significantly reduce the initial setup time. Users can have a working skeleton of their desired application in seconds.
3.  **Best Practices**: Starters mimic "production-ready" structures, ensuring that users start with a solid foundation (folder structure, component separation, routing, etc.).
4.  **Inspiration**: They serve as examples of what is possible with the platform, helping to unblock users who might not know where to begin.
5.  **Consistency**: For teams or educational purposes, starters ensure that everyone begins with the same baseline configuration.

## Technical Architecture

The starter system is designed to be lightweight and dynamically loaded at runtime. It relies on static files served from the `public/` directory.

### Key Components

1.  **`public/starters/selector_map.json`**:
    *   This is the registry of all available starters.
    *   It contains an array of starter definitions, each including an `id`, `name`, `description`, and the `path` to the starter's specific files.
    *   **Example**:
        ```json
        [
            {
                "id": "landing_website",
                "name": "Landing Page Website",
                "description": "A high-converting landing page...",
                "path": "landing_website"
            }
        ]
        ```

2.  **`public/starters/<starter_directory>/`**:
    *   Each starter has its own directory within `public/starters/`.
    *   This directory contains the actual source files for the template.

3.  **`public/starters/<starter_directory>/manifest.json`**:
    *   This file lists all the files that need to be loaded for the starter.
    *   The loader uses this list to fetch the file contents.
    *   **Example**:
        ```json
        [
            "src/App.jsx",
            "src/index.css",
            "src/components/Hero.jsx"
        ]
        ```

4.  **`src/utils/starterLoader.js`**:
    *   This is the utility function responsible for fetching the `selector_map.json`, finding the selected starter, reading its `manifest.json`, and then fetching the content of each file to populate the editor.

## How to Add a New Starter

To add a new starter to the platform, follow these steps:

1.  **Create the Directory**:
    *   Create a new folder in `public/starters/` (e.g., `public/starters/my_new_starter`).

2.  **Add Source Files**:
    *   Place your template files (e.g., `App.jsx`, `styles.css`, components) into this directory.
    *   Ensure the structure matches how you want it to appear in the user's project (e.g., if you want `src/App.jsx`, place it inside `public/starters/my_new_starter/src/App.jsx`).

3.  **Create Manifest**:
    *   Create a `manifest.json` file in your starter directory.
    *   List all the file paths relative to the starter directory.

4.  **Register the Starter**:
    *   Open `public/starters/selector_map.json`.
    *   Add a new entry for your starter with a unique `id`, descriptive `name`, and `description`.
