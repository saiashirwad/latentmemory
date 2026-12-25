# Files in a personal Space

**Two minutes of raw audio fit on the test server. Five minutes do not.**
[The recorder](../../ios/Speech/VoiceRecorder.swift) writes 16 kHz, 16-bit
mono PCM. That is 32,000 bytes per second, plus CAF overhead. Two minutes
need 3.84 MB and five need 9.60 MB before headers. A five-minute recording
encoded at 64 kb/s would need about 2.40 MB. These are estimates.
The experiment leaves audio on the device.

## Limits we measured

Run `node --test blobs.test.ts` here after `npm ci`. The tests use OAuth
on disposable, loopback-only reference PDS 0.7.3 instances.

| Check | Result |
| --- | --- |
| Upload and link 5,242,880 bytes (5 MiB) | Accepted |
| Upload 5,242,881 bytes | HTTP 413 |
| Upload a MIME type outside the OAuth grant | HTTP 403 |
| First link with a mismatched size | `InvalidSize` |
| List with limits 1,000 and 1,001 | Accepted, then HTTP 400 |

Check the account host's [optional `blobUploadLimit`](https://github.com/bluesky-social/atproto/blob/main/lexicons/com/atproto/server/describeServer.json)
before sending bytes. The [reference default](https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/config/config.ts)
is configurable. [Host quotas and application rules](https://atproto.com/specs/blob)
can impose other limits. These tests establish no production quota.
[Space listing](https://github.com/bluesky-social/atproto/blob/main/lexicons/com/atproto/space/listBlobs.json)
defaults to 500 file identifiers per page. Follow the cursor until it disappears.

## Who can get the file

1. Request a [blob upload grant](https://atproto.com/specs/permission) for
   the MIME type, such as `blob:audio/wav`. Upload bytes with
   `com.atproto.repo.uploadBlob`. The new, unlinked file was invisible to
   reads and listings. Unlinked uploads are temporary.
2. Include the returned blob object in a Space record. Our one-second WAV
   came back byte for byte through [space.getBlob](https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/api/com/atproto/space/getBlob.ts).
   Two records linking it produced one CID in `space.listBlobs`. Anonymous
   access failed. [Spaces](https://atproto.com/specs/space) control access.
   The host can still read the file.
3. Each Space requires its own reference. A public record linking the same
   bytes made them [publicly downloadable](https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/api/com/atproto/sync/getBlob.ts)
   on the local server. Removing that record stopped public reads and
   preserved the remaining private link.
4. Deleting a record, clearing records or deleting the Space removed the
   corresponding links. After the final link disappeared, downloads and
   attempts to reuse the old blob object failed with `BlobNotFound`.
   [Physical cleanup runs asynchronously](https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/actor-store/blob/transactor.ts).
   The tests verify server access only. Deletion cannot recall copies.
