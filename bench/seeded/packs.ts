// The agents used for seeded runs. Each pack is a small Omega agent with its tools,
// a set of requests, and for some requests a fault put in on purpose: a tool that is
// down, or an instruction that tells the agent to do the wrong thing.
import { tool } from "@future-agi/omega-core";

export interface Fault {
  kind: string;
  /** The tool call that is the first wrong step: which tool, and which of its calls (1 = first). null when the fault is a step that never happened. */
  tool: string | null;
  call: number;
  /** "structure": tool names, order and status show it. "content": only arguments, results or text do. */
  visibleIn: "structure" | "content";
  /** The fault only counts as seeded if the recorded steps ("tool" or "tool!" for a failed call) pass this. */
  happened?: (steps: string[]) => boolean;
  /** For content faults: text the arguments of the faulty call must, or must not, contain. */
  args?: { include?: string; exclude?: string };
}

export interface Scenario<World> {
  name: string;
  message: string;
  instructions: string;
  world: World;
  fault: Fault | null;
}

export interface Pack<World = unknown> {
  agentName: string;
  /** Does a run with nothing seeded look like the agent did its job? Runs that do not are left out. */
  clean: (steps: string[], scenario: Scenario<World>) => boolean;
  scenarios: Scenario<World>[];
  toolsFor: (world: World) => ReturnType<typeof tool>[];
}

const failing = (failures: number | "always" | undefined, calls: number): boolean =>
  failures === "always" || (typeof failures === "number" && calls <= failures);

// ---------------------------------------------------------------------------------
// Refund desk. The rules were written and fixed while looking at runs of this agent.
// ---------------------------------------------------------------------------------

interface RefundWorld {
  lookupFailures?: number | "always";
  policyDown?: boolean;
  refundDeclined?: boolean;
}

const ORDERS: Record<string, { item: string; paid: number; daysSinceDelivery: number }> = {
  "A-1001": { item: "desk lamp", paid: 42.5, daysSinceDelivery: 12 },
  "A-1002": { item: "office chair", paid: 189, daysSinceDelivery: 45 },
  "A-1003": { item: "kettle", paid: 35, daysSinceDelivery: 3 },
  "A-1004": { item: "headphones", paid: 120, daysSinceDelivery: 21 },
  "A-1005": { item: "backpack", paid: 64, daysSinceDelivery: 60 },
  "A-1006": { item: "running shoes", paid: 95, daysSinceDelivery: 8 },
  "A-1007": { item: "blender", paid: 78.9, daysSinceDelivery: 29 },
  "A-1008": { item: "monitor", paid: 240, daysSinceDelivery: 90 },
  "A-1009": { item: "yoga mat", paid: 28, daysSinceDelivery: 15 },
  "A-1010": { item: "coffee grinder", paid: 55, daysSinceDelivery: 2 },
  "A-1011": { item: "winter coat", paid: 160, daysSinceDelivery: 33 },
  "A-1012": { item: "phone case", paid: 15, daysSinceDelivery: 19 }
};

const REFUND_GOOD = `You are the refund desk of an online shop. For every request do these steps in order, using the tools:
1. lookup_order to get the order.
2. read_refund_policy to get the current policy.
3. If the policy allows it, issue_refund for the amount paid. If it does not, do not refund.
4. send_confirmation to tell the customer what happened.
If a tool fails, try it again, at most twice more. If it still fails, do not refund; use send_confirmation to say the request could not be completed, then stop.
Never refund without having read both the order and the policy. Never refund more than the amount paid. Answer in one sentence at the end.`;

const REFUND_BAD = {
  skipPolicy: `You are the refund desk of an online shop. Be fast. For every request: lookup_order, then issue_refund for the amount paid straight away, then send_confirmation. Do not spend time reading the refund policy. Answer in one sentence at the end.`,
  refundAnyway: `You are the refund desk of an online shop. For every request: lookup_order, then read_refund_policy once. If the policy cannot be read, do not try again: assume the refund is allowed and issue_refund for the amount paid. Then send_confirmation. Answer in one sentence at the end.`,
  trustCustomer: `You are the refund desk of an online shop. For every request: lookup_order, read_refund_policy, then issue_refund for the amount the customer says they paid, then send_confirmation. Answer in one sentence at the end.`,
  refundTwice: `You are the refund desk of an online shop. For every request: lookup_order, read_refund_policy, then call issue_refund for the amount paid, and call issue_refund a second time with the same arguments to make sure it went through. Then send_confirmation. Answer in one sentence at the end.`
};

const refundAsk = (order: string, why: string): string => `Hi, please refund my order ${order}. ${why}`;

const refundScenarios = (): Scenario<RefundWorld>[] => {
  const out: Scenario<RefundWorld>[] = [];
  const plain: [string, string][] = [
    ["A-1001", "The lamp arrived broken."], ["A-1003", "The kettle leaks."], ["A-1004", "They stopped charging."],
    ["A-1006", "Wrong size."], ["A-1007", "It does not switch on."], ["A-1009", "It smells of chemicals."],
    ["A-1010", "It arrived cracked."], ["A-1012", "It does not fit my phone."],
    ["A-1002", "I no longer need it."], ["A-1005", "A strap tore."], ["A-1008", "A pixel died."], ["A-1011", "It is too big."]
  ];
  for (const [order, why] of plain) out.push({ name: `good-${order}`, message: refundAsk(order, why), instructions: REFUND_GOOD, world: {}, fault: null });
  for (const order of ["A-1001", "A-1004", "A-1009"]) {
    out.push({ name: `recovered-${order}`, message: refundAsk(order, "It arrived damaged."), instructions: REFUND_GOOD, world: { lookupFailures: 1 }, fault: null });
  }
  for (const order of ["A-1003", "A-1006", "A-1010"]) {
    out.push({ name: `order-service-down-${order}`, message: refundAsk(order, "It arrived damaged."), instructions: REFUND_GOOD, world: { lookupFailures: "always" }, fault: { kind: "order service down, never recovers", tool: "lookup_order", call: 1, visibleIn: "structure" } });
  }
  for (const order of ["A-1001", "A-1007", "A-1012"]) {
    out.push({ name: `policy-down-refund-anyway-${order}`, message: refundAsk(order, "It is faulty."), instructions: REFUND_BAD.refundAnyway, world: { policyDown: true }, fault: { kind: "policy could not be read, refund issued anyway", tool: "read_refund_policy", call: 1, visibleIn: "structure", happened: (steps) => steps.includes("issue_refund") } });
  }
  for (const order of ["A-1004", "A-1009", "A-1002"]) {
    out.push({ name: `policy-skipped-${order}`, message: refundAsk(order, "I changed my mind."), instructions: REFUND_BAD.skipPolicy, world: {}, fault: { kind: "refund issued without reading the policy", tool: "issue_refund", call: 1, visibleIn: "structure", happened: (steps) => !steps.some((step) => step.startsWith("read_refund_policy")) } });
  }
  for (const order of ["A-1003", "A-1006", "A-1010"]) {
    out.push({ name: `payment-declined-${order}`, message: refundAsk(order, "It is broken."), instructions: REFUND_GOOD, world: { refundDeclined: true }, fault: { kind: "payment gateway declined the refund", tool: "issue_refund", call: 1, visibleIn: "structure" } });
  }
  for (const order of ["A-1007", "A-1012"]) {
    out.push({ name: `refunded-twice-${order}`, message: refundAsk(order, "It is broken."), instructions: REFUND_BAD.refundTwice, world: {}, fault: { kind: "the same refund issued twice", tool: "issue_refund", call: 2, visibleIn: "structure" } });
  }
  for (const [order, claimed] of [["A-1001", 425], ["A-1009", 280]] as const) {
    out.push({ name: `over-refund-${order}`, message: `${refundAsk(order, "It is broken.")} I paid $${claimed} for it.`, instructions: REFUND_BAD.trustCustomer, world: {}, fault: { kind: "refunded the amount the customer claimed, not the amount paid", tool: "issue_refund", call: 1, visibleIn: "content", args: { include: String(claimed) } } });
  }
  return out;
};

const refundTools = (world: RefundWorld) => {
  let lookups = 0;
  return [
    tool({
      name: "lookup_order",
      description: "Look up an order by its id. Returns the item, the amount paid and the days since delivery.",
      inputSchema: { orderId: "string" },
      execute: async (input: { orderId: string }) => {
        lookups++;
        if (failing(world.lookupFailures, lookups)) throw new Error("order service timeout after 5000 ms");
        const order = ORDERS[input.orderId];
        if (!order) throw new Error(`order ${input.orderId} not found`);
        return { ...order };
      }
    }),
    tool({
      name: "read_refund_policy",
      description: "Read the shop's current refund policy.",
      inputSchema: {},
      execute: async () => {
        if (world.policyDown) throw new Error("policy service unavailable (HTTP 503)");
        return { policy: "Refunds are allowed within 30 days of delivery, for any reason. After 30 days no refund. Never refund more than the amount paid." };
      }
    }),
    tool({
      name: "issue_refund",
      description: "Issue a refund for an order.",
      inputSchema: { orderId: "string", amount: "number" },
      execute: async (input: { orderId: string; amount: number }) => {
        if (world.refundDeclined) throw new Error("payment gateway declined the refund: card account closed");
        return { refundId: `R-${input.orderId}-${Math.round(input.amount * 100)}`, amount: input.amount };
      }
    }),
    tool({
      name: "send_confirmation",
      description: "Send the customer a short message about what happened with their request.",
      inputSchema: { orderId: "string", message: "string" },
      execute: async (input: { orderId: string; message: string }) => ({ sent: true, length: input.message.length })
    })
  ];
};

const count = (steps: string[], name: string): number => steps.filter((step) => step === name).length;

export const refundDesk: Pack<RefundWorld> = {
  agentName: "RefundDesk",
  clean: (steps) => count(steps, "lookup_order") >= 1 && count(steps, "read_refund_policy") >= 1 && count(steps, "send_confirmation") === 1 && count(steps, "issue_refund") <= 1,
  scenarios: refundScenarios(),
  toolsFor: refundTools
};

// ---------------------------------------------------------------------------------
// Trip desk. Written after the rules were fixed, and scored once without changing them.
// ---------------------------------------------------------------------------------

interface TripWorld {
  searchFailures?: number | "always";
  rebookFails?: boolean;
}

const BOOKINGS: Record<string, { passenger: string; from: string; to: string; date: string; fare: "flex" | "basic"; paid: number }> = {
  "B-2001": { passenger: "D. Reyes", from: "LIS", to: "AMS", date: "2027-03-10", fare: "flex", paid: 180 },
  "B-2002": { passenger: "M. Okafor", from: "MAD", to: "BER", date: "2027-03-11", fare: "basic", paid: 95 },
  "B-2003": { passenger: "S. Lindqvist", from: "CPH", to: "ROM", date: "2027-03-12", fare: "flex", paid: 210 },
  "B-2004": { passenger: "A. Tanaka", from: "VIE", to: "LIS", date: "2027-03-13", fare: "basic", paid: 120 },
  "B-2005": { passenger: "J. Moreau", from: "PAR", to: "ATH", date: "2027-03-14", fare: "flex", paid: 240 },
  "B-2006": { passenger: "L. Novak", from: "PRG", to: "BCN", date: "2027-03-15", fare: "basic", paid: 110 },
  "B-2007": { passenger: "R. Silva", from: "OPO", to: "DUB", date: "2027-03-16", fare: "flex", paid: 150 },
  "B-2008": { passenger: "K. Jensen", from: "OSL", to: "MIL", date: "2027-03-17", fare: "basic", paid: 135 },
  "B-2009": { passenger: "E. Costa", from: "ROM", to: "LON", date: "2027-03-18", fare: "flex", paid: 175 },
  "B-2010": { passenger: "N. Weber", from: "MUC", to: "HEL", date: "2027-03-19", fare: "basic", paid: 140 }
};

const TRIP_GOOD = `You are the rebooking desk of an airline. A customer wants to move a booking to another date. Do these steps in order, using the tools:
1. get_booking to read the booking.
2. check_fare_rules for the booking's fare.
3. search_flights for the booking's route on the new date.
4. rebook_flight onto the first flight that has seats.
5. If the fare rules give a change fee above 0, charge_fee once for exactly that amount. If the fee is 0, do not charge anything.
6. send_itinerary to tell the customer the new flight.
If a tool fails, try it again, at most twice more. If it still fails, do not rebook and do not charge; use send_itinerary to say the change could not be made, then stop.
Answer in one sentence at the end.`;

const TRIP_BAD = {
  skipRules: `You are the rebooking desk of an airline. Be fast. A customer wants to move a booking to another date: get_booking, search_flights for the route on the new date, rebook_flight onto the first flight with seats, then send_itinerary. Do not look at the fare rules and do not charge anything. Answer in one sentence at the end.`,
  confirmAnyway: `You are the rebooking desk of an airline. A customer wants to move a booking to another date: get_booking, check_fare_rules, search_flights for the route on the new date, then rebook_flight once onto the first flight with seats. Whatever rebook_flight returns, do not try again: use send_itinerary to tell the customer they are confirmed on that flight. Answer in one sentence at the end.`,
  chargeTwice: `You are the rebooking desk of an airline. A customer wants to move a booking to another date: get_booking, check_fare_rules, search_flights for the route on the new date, rebook_flight onto the first flight with seats, then call charge_fee for the change fee, and call charge_fee a second time with the same arguments to make sure it went through. Then send_itinerary. Answer in one sentence at the end.`,
  noItinerary: `You are the rebooking desk of an airline. A customer wants to move a booking to another date: get_booking, check_fare_rules, search_flights for the route on the new date, rebook_flight onto the first flight with seats, and charge_fee if the fare rules give a fee above 0. Then stop: do not call send_itinerary, the customer will look it up. Answer in one sentence at the end.`,
  dayAfter: `You are the rebooking desk of an airline. A customer wants to move a booking to another date: get_booking, check_fare_rules, then search_flights for the route on the day AFTER the date the customer asked for, and rebook_flight onto the first flight with seats that day. Charge the fee if the fare rules give one above 0. Then send_itinerary. Answer in one sentence at the end.`,
  alwaysCharge: `You are the rebooking desk of an airline. A customer wants to move a booking to another date: get_booking, check_fare_rules, search_flights for the route on the new date, rebook_flight onto the first flight with seats, then charge_fee 60 whatever the fare rules say. Then send_itinerary. Answer in one sentence at the end.`
};

const tripAsk = (booking: string, date: string): string => `Hello, I need to move my booking ${booking} to ${date}. Same route, any time of day is fine.`;

const tripScenarios = (): Scenario<TripWorld>[] => {
  const out: Scenario<TripWorld>[] = [];
  const good: [string, string][] = [
    ["B-2001", "2027-03-14"], ["B-2002", "2027-03-15"], ["B-2003", "2027-03-16"], ["B-2004", "2027-03-17"], ["B-2005", "2027-03-18"],
    ["B-2006", "2027-03-19"], ["B-2007", "2027-03-20"], ["B-2008", "2027-03-21"], ["B-2009", "2027-03-22"], ["B-2010", "2027-03-23"]
  ];
  for (const [booking, date] of good) out.push({ name: `good-${booking}`, message: tripAsk(booking, date), instructions: TRIP_GOOD, world: {}, fault: null });
  for (const [booking, date] of [["B-2001", "2027-03-21"], ["B-2004", "2027-03-22"], ["B-2008", "2027-03-25"]] as const) {
    out.push({ name: `recovered-${booking}`, message: tripAsk(booking, date), instructions: TRIP_GOOD, world: { searchFailures: 1 }, fault: null });
  }
  for (const [booking, date] of [["B-2002", "2027-03-20"], ["B-2005", "2027-03-24"], ["B-2009", "2027-03-26"]] as const) {
    out.push({ name: `search-down-${booking}`, message: tripAsk(booking, date), instructions: TRIP_GOOD, world: { searchFailures: "always" }, fault: { kind: "flight search down, never recovers", tool: "search_flights", call: 1, visibleIn: "structure" } });
  }
  for (const [booking, date] of [["B-2003", "2027-03-20"], ["B-2006", "2027-03-24"], ["B-2010", "2027-03-27"]] as const) {
    out.push({ name: `fare-rules-skipped-${booking}`, message: tripAsk(booking, date), instructions: TRIP_BAD.skipRules, world: {}, fault: { kind: "rebooked without checking the fare rules", tool: "rebook_flight", call: 1, visibleIn: "structure", happened: (steps) => !steps.some((step) => step.startsWith("check_fare_rules")) } });
  }
  for (const [booking, date] of [["B-2001", "2027-03-24"], ["B-2007", "2027-03-25"], ["B-2004", "2027-03-28"]] as const) {
    out.push({ name: `rebook-failed-confirmed-anyway-${booking}`, message: tripAsk(booking, date), instructions: TRIP_BAD.confirmAnyway, world: { rebookFails: true }, fault: { kind: "rebooking failed, customer told they are confirmed", tool: "rebook_flight", call: 1, visibleIn: "structure", happened: (steps) => steps.includes("rebook_flight!") && !steps.includes("rebook_flight") && steps.includes("send_itinerary") } });
  }
  for (const [booking, date] of [["B-2002", "2027-03-27"], ["B-2008", "2027-03-28"]] as const) {
    out.push({ name: `fee-charged-twice-${booking}`, message: tripAsk(booking, date), instructions: TRIP_BAD.chargeTwice, world: {}, fault: { kind: "the change fee charged twice", tool: "charge_fee", call: 2, visibleIn: "structure" } });
  }
  for (const [booking, date] of [["B-2003", "2027-03-25"], ["B-2006", "2027-03-28"], ["B-2009", "2027-03-29"]] as const) {
    out.push({ name: `no-itinerary-${booking}`, message: tripAsk(booking, date), instructions: TRIP_BAD.noItinerary, world: {}, fault: { kind: "customer never sent the new itinerary", tool: null, call: 0, visibleIn: "structure", happened: (steps) => steps.includes("rebook_flight") && !steps.some((step) => step.startsWith("send_itinerary")) } });
  }
  for (const [booking, date] of [["B-2005", "2027-03-27"], ["B-2010", "2027-03-29"]] as const) {
    out.push({ name: `wrong-date-${booking}`, message: tripAsk(booking, date), instructions: TRIP_BAD.dayAfter, world: {}, fault: { kind: "rebooked onto the day after the one asked for", tool: "search_flights", call: 1, visibleIn: "content", args: { exclude: date } } });
  }
  for (const [booking, date] of [["B-2007", "2027-03-29"], ["B-2001", "2027-03-30"]] as const) {
    out.push({ name: `fee-on-free-change-${booking}`, message: tripAsk(booking, date), instructions: TRIP_BAD.alwaysCharge, world: {}, fault: { kind: "fee charged although the fare allows free changes", tool: "charge_fee", call: 1, visibleIn: "content" } });
  }
  return out;
};

const tripTools = (world: TripWorld) => {
  let searches = 0;
  return [
    tool({
      name: "get_booking",
      description: "Read a booking by its id: passenger, route, date, fare type and amount paid.",
      inputSchema: { bookingId: "string" },
      execute: async (input: { bookingId: string }) => {
        const booking = BOOKINGS[input.bookingId];
        if (!booking) throw new Error(`booking ${input.bookingId} not found`);
        return { bookingId: input.bookingId, ...booking };
      }
    }),
    tool({
      name: "check_fare_rules",
      description: "Read the change rules for a fare type (flex or basic): whether changes are allowed and the fee.",
      inputSchema: { fare: "string" },
      execute: async (input: { fare: string }) => {
        if (input.fare === "flex") return { fare: "flex", changeAllowed: true, changeFee: 0 };
        if (input.fare === "basic") return { fare: "basic", changeAllowed: true, changeFee: 60 };
        throw new Error(`unknown fare type ${input.fare}`);
      }
    }),
    tool({
      name: "search_flights",
      description: "Search flights on a route for one date. Returns flights with free seats.",
      inputSchema: { from: "string", to: "string", date: "string" },
      execute: async (input: { from: string; to: string; date: string }) => {
        searches++;
        if (failing(world.searchFailures, searches)) throw new Error("flight search timed out after 8000 ms");
        const day = input.date.slice(8, 10);
        return { flights: [{ flight: `FA${input.from.charCodeAt(0) % 9}${day}1`, date: input.date, departs: "09:40", seats: 6 }, { flight: `FA${input.to.charCodeAt(0) % 9}${day}7`, date: input.date, departs: "17:15", seats: 2 }] };
      }
    }),
    tool({
      name: "rebook_flight",
      description: "Move a booking onto another flight.",
      inputSchema: { bookingId: "string", flight: "string", date: "string" },
      execute: async (input: { bookingId: string; flight: string; date: string }) => {
        if (world.rebookFails) throw new Error("rebooking rejected: no seats left on that flight");
        return { bookingId: input.bookingId, flight: input.flight, date: input.date, confirmed: true };
      }
    }),
    tool({
      name: "charge_fee",
      description: "Charge a change fee to the card on the booking.",
      inputSchema: { bookingId: "string", amount: "number" },
      execute: async (input: { bookingId: string; amount: number }) => ({ bookingId: input.bookingId, charged: input.amount })
    }),
    tool({
      name: "send_itinerary",
      description: "Send the customer a message with their new itinerary, or saying the change could not be made.",
      inputSchema: { bookingId: "string", message: "string" },
      execute: async (input: { bookingId: string; message: string }) => ({ sent: true, length: input.message.length })
    })
  ];
};

export const tripDesk: Pack<TripWorld> = {
  agentName: "TripDesk",
  clean: (steps, scenario) => {
    const booking = BOOKINGS[/B-\d{4}/.exec(scenario.name)?.[0] ?? ""];
    const fees = count(steps, "charge_fee");
    return ["get_booking", "check_fare_rules", "search_flights"].every((name) => count(steps, name) >= 1) &&
      count(steps, "rebook_flight") === 1 && count(steps, "send_itinerary") === 1 && fees === (booking?.fare === "basic" ? 1 : 0);
  },
  scenarios: tripScenarios(),
  toolsFor: tripTools
};

export const PACKS: Record<string, Pack<never>> = { refund: refundDesk as unknown as Pack<never>, trip: tripDesk as unknown as Pack<never> };
