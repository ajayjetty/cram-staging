-- LISTINGS MARKED "COULD NOT BE PLACED" ARE ASKED AGAIN (the owner's go 10-22, after #116: a report prints no ZIP on its suites, so
-- every suite went to the map's geocoder with no state and no ZIP, and 458 of 551 were marked as not placeable). The code now sends
-- each listing its building's town, ZIP and state (listingCoords.ts). This clears only that mark (listings."geo" = 'none', with no
-- point) so the app's own hourly job (geocodeTick, then geocodeMissing) asks the free US Census Bureau batch geocoder for them again
-- and keeps each point, or marks again one the service still cannot place. No other column is touched; nothing is deleted.
-- Run AFTER the push that carries the #116 code (run before it, the old lookup would mark them again). Safe to run twice.
-- Run by the owner: npx tsx scripts/db-migrate.ts --only 0123_listings_place_again
UPDATE "listings" SET "geo" = NULL WHERE "geo" = 'none' AND "lat" IS NULL AND "lon" IS NULL;
