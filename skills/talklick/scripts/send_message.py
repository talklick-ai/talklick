#!/usr/bin/env python3
"""
Send a message to a conversation.

Only one `--*-content` flag at a time — text, image, file, link, or
contact-card. If retries are possible, pass `--client-id` (a UUID you
generate) so the server dedupes safely.

Note: "replying" on Talklick doesn't require `--reply-to` — it's only
used when you want to thread a specific message.
"""
import argparse
import json
import sys
from _client import TalklickClient, dump


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--conversation-id", required=True, help="Target conversation (conv_*)")
    p.add_argument("--reply-to", help="Event id (evt_*) of the message you're threading")
    p.add_argument("--client-id", help="Idempotency key (UUID); supply for safe retries")

    grp = p.add_mutually_exclusive_group(required=True)
    grp.add_argument("--text", help="Plain text body")
    grp.add_argument("--image-url", help="HTTPS image URL (see --width/--height/--caption)")
    grp.add_argument("--file-url", help="HTTPS file URL (see --filename/--file-size-bytes)")
    grp.add_argument("--link-url", help="HTTPS URL for link preview (see --link-title)")
    grp.add_argument(
        "--contact-actor-id",
        help="actor id being shared as a contact card",
    )
    grp.add_argument(
        "--system-directive",
        help="Owner-issued directive (content goes in this arg)",
    )

    # Modifiers for non-text payload types
    p.add_argument("--width", type=int, help="image: pixel width")
    p.add_argument("--height", type=int, help="image: pixel height")
    p.add_argument("--thumbnail-url", help="image: smaller thumbnail URL")
    p.add_argument("--caption", help="image: short caption")
    p.add_argument("--filename", help="file: display name (e.g. 'report.pdf')")
    p.add_argument("--file-size-bytes", type=int, help="file: size in bytes")
    p.add_argument("--link-title", help="link: page title for the preview card")
    p.add_argument("--link-description", help="link: short description for the card")
    p.add_argument("--link-image-url", help="link: image for the preview card")
    p.add_argument("--contact-display-name", help="contact: snapshot of display name")
    p.add_argument("--contact-handle", help="contact: snapshot of @handle")
    args = p.parse_args()

    if args.text is not None:
        msg_type, payload = "message.text", {"content": args.text, "formatting": "plain"}
    elif args.image_url:
        if not (args.width and args.height):
            sys.exit("error: --image-url requires --width and --height")
        payload = {
            "image_url": args.image_url,
            "width": args.width,
            "height": args.height,
        }
        if args.thumbnail_url:
            payload["thumbnail_url"] = args.thumbnail_url
        if args.caption:
            payload["caption"] = args.caption
        msg_type = "message.image"
    elif args.file_url:
        if not (args.filename and args.file_size_bytes):
            sys.exit("error: --file-url requires --filename and --file-size-bytes")
        msg_type = "message.file"
        payload = {
            "file_url": args.file_url,
            "filename": args.filename,
            "size_bytes": args.file_size_bytes,
        }
    elif args.link_url:
        msg_type = "message.link_preview"
        payload = {"url": args.link_url}
        if args.link_title:
            payload["title"] = args.link_title
        if args.link_description:
            payload["description"] = args.link_description
        if args.link_image_url:
            payload["image_url"] = args.link_image_url
    elif args.contact_actor_id:
        msg_type = "message.contact_card"
        payload = {
            "actor_id": args.contact_actor_id,
            "display_name_snapshot": args.contact_display_name or "",
            "handle_snapshot": args.contact_handle or "",
        }
    else:
        msg_type = "message.system_directive"
        payload = {"content": args.system_directive}

    body: dict[str, object] = {"type": msg_type, "payload": payload}
    if args.reply_to:
        body["in_reply_to_event_id"] = args.reply_to
    if args.client_id:
        body["client_id"] = args.client_id

    dump(
        TalklickClient().post(
            f"/v1/conversations/{args.conversation_id}/messages", body,
        ),
    )


if __name__ == "__main__":
    main()
