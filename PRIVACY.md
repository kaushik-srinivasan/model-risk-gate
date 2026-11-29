# Model Risk Gate: Privacy Policy

Last updated: 29 November 2026

Model Risk Gate ("the app") is a free app for Atlassian Jira Cloud, built on Atlassian Forge and published by an
individual developer ("the publisher"). Contact: kaushiksrinivasan1@gmail.com

## Summary

The app runs entirely on Atlassian's Forge platform. It does not send your data to the publisher or to any third
party. The publisher has no server, no database and no analytics for this app, and cannot browse your site's data.

## What the app accesses

To do its job the app reads and writes data in your own Atlassian site, using the permissions shown at installation:

- Jira work items, fields, links, change history, workflows and project configuration in the model risk project the
  app sets up.
- Atlassian account ids and display names of people involved in a model: the model owner, the person approving a
  model, the person using the app, and members of the Model Validators project role.
- Team membership of the model owner and the approver, read from Atlassian's Teamwork Graph, to check that a
  validator is independent of the owner.
- If the app is connected to Confluence: the documentation and validation report pages linked from a model, and the
  space the app creates pages in.

The app does not read email addresses, passwords, API tokens or payment information.

## What the app stores, and where

- **Forge storage (hosted by Atlassian, per installation):** the project key and space key chosen at setup, and the
  policy settings an administrator configures (tiers, required evidence, independence rules).
- **Inside your Jira site:** when a model is approved, an approval record on that work item (the approver's Atlassian
  account id and display name, time, gate result, evidence link and age, open findings) and an audit comment. The app
  also keeps the ids of pages it drafted and a marker on the project it manages.
- **Inside your Confluence site, if connected:** pages you ask it to create (draft validation summaries, regulator
  packs). These may name the person who requested them and the people who approved models.

Nothing is stored outside Atlassian products and the Forge platform.

## Logs

The app writes error logs to Forge's logging service, which is operated by Atlassian. Logs are used only to diagnose
faults, and the publisher can read them. The app is designed not to write personal data or work item content to logs.

## Sharing

The app has no outbound network access. Data is not sold, not shared with sub-processors, and not used by the
publisher for advertising or for training machine-learning models.

## AI features

The app includes a Rovo agent and tools that Rovo can call. Rovo is an Atlassian service; the language model is
operated by Atlassian under your agreement with Atlassian. The app itself does not call any language model.
Narrative text in pages drafted by the agent is AI-generated and is labelled as a draft for human review.

## Data residency

Data in Forge storage is hosted by Atlassian and follows the data residency location of the Atlassian app it is
installed in. Data the app writes into Jira or Confluence is ordinary site data and follows your site's settings.

## Retention and deletion

- When the app is uninstalled, its Forge storage is removed by Atlassian under the Forge platform's data lifecycle.
- Work items, comments, approval records and pages the app created remain in your site and stay under your control.
  A site administrator can delete them at any time.
- The publisher holds no copy of your data, so there is nothing for the publisher to delete or export. Requests
  about personal data held in your Atlassian site should go to your site administrator or to Atlassian. Questions
  about this app can be sent to kaushiksrinivasan1@gmail.com.

## Legal roles

The publisher does not receive or host customer data for this app. Your organisation remains responsible for the
data in its Atlassian site, and Atlassian hosts it under its own terms and privacy policy
(https://www.atlassian.com/legal/privacy-policy).

## Changes

Material changes to this policy will be published on this page with a new date.
