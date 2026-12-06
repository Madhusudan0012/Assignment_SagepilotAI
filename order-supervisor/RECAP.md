# Merchant recap: Order Supervisor pilot

Hi, here is what I built and how I would run the pilot.

## What I chose to do first
When the courier flags a late parcel, we prepare a WhatsApp update for you to approve **before the customer has to ask**. One named person owns each late order, so two teammates never assume the other has it.

**Why this first:** it removes the "customer chases us" problem and the double-reply confusion, and it is low risk because you approve every message.

## What I would ask your support lead
1. How late is "late" for you, and does it differ by courier?
2. Who owns late orders on each shift, and who is the backup?
3. Can we ever mention compensation, or should we never?
4. Which hours may we message customers?

## Assumption I used to proceed
The support lead owns every late-parcel follow-up, and "late" means the courier marks the parcel as delayed.

## Deferred
Refunds and compensation, a "your parcel is delivered" message, and handling customer replies. They are useful but add risk, so they wait until the basics work.

## Message I would submit for your approval (order SP-1042)
> Hi, a quick update on your order SP-1042. Our courier has told us your parcel is delayed, but they have not shared a new delivery date yet. We are keeping an eye on it and will message you as soon as we have a date. You do not need to do anything, and you can reply here any time if you have questions.

We do not guess a date. If the courier later gives one, a new draft with that date comes to you.

## Who owns the next update
The support lead. If the draft is not approved within 60 minutes, they get a reminder with a list of everything that already happened. If a date is still missing after the customer was told, they are asked to chase the courier.

## How we measure success
**Main metric:** customer "where is my order" messages per delayed order, before we reach out.
**Baseline:** take the last 4 to 8 weeks of WhatsApp chats, match them to orders the courier marked delayed, and count the customer chasers and double replies. Compare the same numbers during the pilot.
**Also watch:** time from courier "delayed" to customer message, and how many drafts you edit.

## What would make me pause the pilot
- A wrong message is approved, or a date is promised that the courier did not give
- Customer complaints go up
- Drafts sit unapproved for long, so customers are still not told
- Many courier updates cannot be matched to orders

## Unfinished, and the trade-off
The agent is a simple rule-based stand-in so the demo is repeatable offline, and approval is simulated. I chose a safe, testable core over a flashy model. A real model and real WhatsApp, order, and courier connections come next.
