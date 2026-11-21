/**
 * THE RECORD FIELDS A LETTER FORM'S BLANK CAN TAKE (generate.ts LETTER_BLANK_FIELDS adds the round's terms): each filled from the deal's
 * records, his account or the day, never from a round. A leaf with no imports, so the letter's tools (capabilities/fillLetter.ts) read the
 * one list without loading the fill.
 */
export const RECORD_BLANK_FIELDS = [
  "$clientName", "$clientCompany", "$otherPartyName", "$propertyAddress", "$propertyStreet", "$propertyCity", "$suite", "$landlordName", "$tenantName", "$brokerName", "$today",
  "$recipientName", "$agentName", "$agentOfBusiness", "$agentAddress", "$agentPhone", "$agentEmail", "$otherAgency", "$otherBroker", "$asking", "$listingType",
  "$spaceSf", "$rentBasis", "$otherBrokerName",
] as const;

/**
 * THE RECORD FIELDS A LETTER'S PANEL EDITS ON THEIR OWN RECORD (the document beside the chat, desk ruling (a), 11-05): each the one fact of
 * one record the letter fills it from, typed (rule 14: the value lives on its record; the letter is made again from it). A record field not
 * here (a client's name, which depends on the deal's sides; the agent's own details) is changed where it lives, and the panel says so.
 */
export const RECORD_BLANK_SOURCES: Partial<Record<(typeof RECORD_BLANK_FIELDS)[number], { record: "deal" | "property"; fact: string }>> = {
  $suite: { record: "deal", fact: "suite" },
  $propertyAddress: { record: "property", fact: "address" },
  $propertyCity: { record: "property", fact: "city" },
};
