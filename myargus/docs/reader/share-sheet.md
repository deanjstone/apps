# Save from the iOS share sheet

A Shortcut saves the page you are looking at to the reader with one tap. It sends the
URL to `POST https://api.example.invalid/reader/save`; the Worker fetches the page, extracts
the article and stores it, so nothing is parsed on the phone.

A URL that is already saved is updated in place: its saved date, reading progress,
read state, labels and highlights stay as they are.

## Mint a token

1. Open **reader → Settings → Share sheet**.
2. Name the token (for example `iPhone`) and press **Create token**.
3. **Copy it now.** The token is shown only once; the database stores only its digest.
   Paste it into the Shortcut in place of `<TOKEN>` below.

The token can only save a URL. Reading, editing and deleting stay on the signed-in
reader session. Revoke a token in the same section; its Shortcut then fails with `401`
on the next save.

## Build the Shortcut

In the Shortcuts app, create a Shortcut and add these actions in order:

1. **Receive** `URLs` **input from** `Share Sheet`.
2. **Get URLs from** `Shortcut Input`.
3. **Get Contents of URL**
   - URL: `https://api.example.invalid/reader/save`
   - Tap **Show More**:
     - Method: `POST`
     - Request Body: `JSON`
     - Add one field: `url` → `URLs` (the magic variable from step 2)
     - Header: `Authorization` → `Bearer <TOKEN>`
     - Header: `Content-Type` → `application/json`
4. Optional: **Show Notification** with the response, so a failure is visible.

Name it *Save to reader*, then in the share sheet scroll the app row and choose
**Edit Actions…** to pin the Shortcut for Safari.

`<TOKEN>` is a placeholder: the real value is the `rdr_…` token minted above. Never
commit it, paste it into an issue, or put it in a file in this repo.

## Check it

```bash
curl -sS -X POST https://api.example.invalid/reader/save \
  -H "Authorization: Bearer $READER_SAVE_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"url":"https://example.com/article"}'
```

A good token answers `200` with `{"article":{…}}`. A missing, unknown or revoked token
answers `401 {"error":"Unauthorized"}`.

## Save a chapter you already have

A source site may block the Worker's fetch, so a client can send the chapter itself.
Send `url`, `title`, `content` and `book` to the same route; the Worker does not fetch
the URL in this case.

```bash
curl -sS -X POST https://api.example.invalid/reader/save \
  -H "Authorization: Bearer $READER_SAVE_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"url":"https://example.com/book-a/chapter-1","title":"Chapter 1","content":"# Chapter 1\n\nText in **Markdown**.","book":"Book A"}'
```

- `title`: the chapter title, required, non-blank.
- `content`: the chapter as Markdown, required, non-blank, at most 512 KiB (UTF-8).
- `book`: the label the chapter is filed under, required. It is stored as an article
  tag, so the library's label filter lists one book's chapters.
- The Markdown is rendered to HTML and cleaned the same way as a fetched page; scripts,
  styles, iframes, objects and embeds are removed.

Answers: `200` with `{"article":{…}}`; `400 {"error":"Missing title"}` (or
`Missing content`, `Missing book`); `400 {"error":"Invalid URL"}`; `413
{"error":"Content too large"}`; `401` for a bad token. Saving the same `url` again
updates the article in place and keeps its reading progress, tags and highlights.
A body with only `url` still fetches the page as above.
