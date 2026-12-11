# Task generation policies

Administrators open the policy library from runtime settings, or manage a binding from scanner details. This interface requires the [matching server feature](https://github.com/wshijiang/network-mapping/blob/main/docs/en/task-generation.md).

## Create and preview

1. Enter a policy name and CIDRs or included ASNs, at least one of which is required. ASN and location conditions intersect within platform-authorized ranges; exclusions take precedence.
2. Select sequential coverage or smart refresh and an IP profile: ports only, service inventory, all stages including vulnerabilities, or UDP inventory. Initial ports follow system defaults. A failed defaults request prompts manual entry.
3. Advanced settings control task size, queue watermarks, intervals and budgets. New policies default to a maximum database age of **240 days**; existing saved values are preserved. A budget of **0** means unlimited and daily accounting follows the system timezone.
4. Preview totals cover **all matches**. The list below contains at most **10 sample task targets**, not the full matching scope. Previewing does not create tasks, move cursors, reserve budgets or guarantee scanner availability.

## Save and bind

Saving a revision leaves existing bindings unchanged. Saving and applying updates the bound scanners and cancels pending work from the superseded revision; running tasks continue. Choose global tasks, a custom policy or disabled automatic work per scanner. A custom policy accepts global tasks only when enabled explicitly.

Closing an editor or leaving the page offers one prompt with **Save and leave**, **Discard and leave**, and **Continue editing**. Failed saves, Escape and backdrop clicks preserve the draft. Stale defaults responses cannot replace a newer editor.

Missing or stale required ASN/location data stops generation without relaxing filters. Errors remain visible in the editor. See the [Chinese guide](https://github.com/wshijiang/network-mapping-vue/blob/main/docs/TASK_GENERATION.md) for the complete workflow.
