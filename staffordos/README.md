# StaffordOS planning

Start with the [StaffordOS Roadmap V4.0](authority/CANONICAL_STAFFORDOS_ROADMAP_V4_0.md). It governs portfolio priorities once merged into main. The roadmap owner is Ross Stafford.

**First priority** — win and fulfill one genuine $750 Automation Opportunity Blueprint. Ask one owner about a recent workflow failure and its cost. Rehearse a single coherent delivery alongside qualification. Verify the payment path, monitoring, operator access and delivery capacity before inviting payment.

The next proof is one verified purchase matched to one authorized engagement, followed by timely contact, six reviewed deliverables, buyer access and a recorded review disposition. Record economics and buyer decisions separately. See sections 1 and 2 for the full criteria.

## Reading older records

| Record | How to use it |
|---|---|
| [V2](authority/output/current_success_roadmap_v2.md) and [north star](authority/output/current_north_star_v1.md) | Retain the S2H merchant payment proof within ShopiFixer. V4.0 supersedes their company-wide priority after adoption. |
| [Roadmap lock](authority/output/current_roadmap_lock_v1.md) and [checkpoint](authority/output/current_truth_checkpoint_v1.md) | Preserve the S2G history and restrictions. Never infer payment or execution permission from a portfolio decision. |
| [Authority registry](authority/authority_registry_v1.json) and [Mission 002 validator](qa/validate_mission_002_shopifixer_execution_binding_v1.mjs) | The registry's next required phase is BLUEPRINT_FIRST_PAID_FULFILLMENT. Mission 002 checks S2H only under product_payment_phases.ShopiFixer. Neither phase grants execution authority. |

Run `node staffordos/authority/validate_authority_registry_v1.mjs` and `node staffordos/qa/validate_mission_002_shopifixer_execution_binding_v1.mjs` from the repository root. Neither validation authorizes a production release or marks a merchant gate complete. If a tool gives conflicting instructions, report the discrepancy before acting. Maintain strategy in the linked master. Keep generated reports and historical evidence distinct.
