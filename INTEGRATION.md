# Nemu real integration patch

Copy `src/lib/nemuTaskInterpreter.js` into the same path in the Nemu repository.

In the component that currently builds the preview, replace the old parser call with:

```js
import { understandNemuTask, createNemuTasks } from "../lib/nemuTaskInterpreter.js";

const result = understandNemuTask(textareaValue);
setPreviewTasks(result.tasks); // render every item, not only result.tasks[0]
```

In the Create task button handler:

```js
const result = await createNemuTasks(textareaValue, async task => {
  return await yourExistingSaveFunction({
    title: task.title,
    description: task.description,
    dueAt: task.dueAt,
    priority: task.priority,
    repeat: task.repeat,
    labels: task.labels
  });
});

if (!result.ok) throw new Error(result.errors.map(x => x.error).join(", "));
```

Important: preview and save code must iterate through `result.tasks`. Using only `result.tasks[0]` recreates the original one-time-only bug. Map field names in the save adapter if Nemu uses `dueDate`, `due_date`, `notes`, or another schema.
