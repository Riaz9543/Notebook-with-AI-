# Notebook — Public Notes & Thought Sharing Platform

Live site: [notebook-with-ai.vercel.app](https://notebook-with-ai.vercel.app)

A fast, minimal web app for keeping **private personal notes** and **sharing public notes and thoughts** with everyone.

## Features

- **Personal Notes**: Create, edit, delete, search, and sort your private notes by category, date, title, or serial number.
- **Public Notes & Thought Sharing**: Toggle any note **Public** when creating, editing, or viewing it so everyone can read it in the **Public Notes** tab.
- **Public Comments**: Any signed-in user can comment on public notes in real time (authors can delete their own comments, and note owners can moderate comments on their notes).
- **Shareable SEO Pages**: Every public note has its own server-rendered URL (`/note/<id>`) included in the dynamic `/sitemap.xml`.
- **Guest Reading**: Anyone can browse, search, and read public notes and comments without signing in.
- **Owner-Only Control**: Only the author can edit, delete, or make a public note private again.
- **Fast Loading & Dark Mode**: Instant page rendering with light and dark reading themes.

## Tech Stack

- Vanilla HTML, CSS, and ES Modules (single-file `index.html`)
- Firebase Authentication (Email/Password & Google)
- Firebase Realtime Database (`notes/$uid`, `counters/$uid`, and `publicNotes/$noteId`)
- Hosted on Vercel

## Firebase Realtime Database Rules

Enable these rules so anyone can read `publicNotes` while only authors can modify their own notes:

```json
{
  "rules": {
    "notes": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "counters": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "publicNotes": {
      ".read": true,
      "$noteId": {
        ".write": "auth != null && ((!data.exists() && newData.child('authorId').val() === auth.uid) || (data.exists() && data.child('authorId').val() === auth.uid && (!newData.exists() || newData.child('authorId').val() === auth.uid)))"
      }
    },
    "publicComments": {
      "$noteId": {
        ".read": true,
        "$commentId": {
          ".write": "auth != null && ((!data.exists() && newData.child('authorId').val() === auth.uid && newData.child('text').isString() && newData.child('text').val().length > 0 && newData.child('text').val().length <= 1000) || (data.exists() && !newData.exists() && (data.child('authorId').val() === auth.uid || root.child('publicNotes').child($noteId).child('authorId').val() === auth.uid)))"
        }
      }
    }
  }
}
```
