import { expect, it } from "vitest";
import { readUsernameChips } from "@/components/UsernameChips";

it("retains malformed chips without displacing valid usernames from a shared link", () => {
  expect(readUsernameChips("@alice, ALICE, bob, bad_name, carol, dave, eve, extra")).toEqual([
    "alice", "bob", "bad_name", "carol", "dave", "eve",
  ]);
});
