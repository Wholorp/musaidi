// What Claude can do from a chat. bot.js attaches the code that runs each tool.
// `guarded` tools act on the world, so they refuse to run in a turn that read outside text.
// `untrusted` tools return text written by people outside the chat.
export const TOOLS = {
  task_create: {
    description: 'يسجل مهمة في موقع المهام. إذا لم يتضح ما المهمة فاسأل أولاً.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD، أو YYYY-MM-DDTHH:MM لو فيه ساعة، أو نص فارغ' },
      },
      required: ['title'],
    },
  },
  task_list: {
    untrusted: true,
    description: 'يعرض مهام {owner} غير المنتهية من موقع المهام.',
    input_schema: { type: 'object', properties: {} },
  },
  proposal_action: {
    guarded: true,
    description: 'ينفذ قرار {owner} في مهمة مقترحة: save يسجلها في الموقع، send يرسل رسالتها، discard يلغيها.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        action: { type: 'string', enum: ['save', 'send', 'discard'] },
      },
      required: ['id', 'action'],
    },
  },
  note_add: {
    description: 'يسجل ملاحظة ل{owner} في صفحة الملاحظات في موقع المهام. اكتب الملاحظة كما قالها، بدون إضافة من عندك.',
    input_schema: {
      type: 'object',
      properties: { content: { type: 'string' } },
      required: ['content'],
    },
  },
  note_list: {
    untrusted: true,
    description: 'يعرض ملاحظات {owner} المحفوظة في موقع المهام، الأحدث أولاً، مع رقم كل ملاحظة.',
    input_schema: { type: 'object', properties: {} },
  },
  note_delete: {
    guarded: true,
    description: 'يحذف ملاحظة برقمها من note_list. استخدمه فقط إذا طلب {owner} حذفها.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'integer' } },
      required: ['id'],
    },
  },
  finance_status: {
    untrusted: true,
    description: 'يعرض مالية {owner} لشهر: الدخل والمصروف والادخار الفعلي، بنود الخطة الثابتة ومواعيدها وهل سُجلت (مع أرقامها)، الصرف حسب الفئة مقابل الميزانية، آخر العمليات، السلف المفتوحة بأرقامها، وأهداف الادخار.',
    input_schema: {
      type: 'object',
      properties: { month: { type: 'string', description: 'YYYY-MM، والافتراضي الشهر الحالي' } },
    },
  },
  finance_record: {
    description: 'يسجل عملية فعلية: مصروف صرفه {owner} أو دخل وصله. لا تخمن المبلغ. إذا كانت العملية بنداً في الخطة (مثل الراتب أو الإيجار) فاستخدم plan_done بدلاً منه. إذا أرسل {owner} رسالة بنك أو إشعار بطاقة فاستخرج منها المبلغ والجهة والتاريخ وآخر 4 أرقام البطاقة في account.',
    input_schema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['expense', 'income'] },
        amount: { type: 'number' },
        title: { type: 'string', description: 'وصف قصير مثل: بنزين' },
        category: {
          type: 'string',
          enum: ['سكن', 'فواتير', 'أكل', 'مواصلات', 'تسوق', 'صحة', 'تعليم', 'ترفيه', 'اشتراكات', 'أهل وهدايا', 'أخرى', 'راتب', 'عمل حر', 'مكافأة', 'دخل آخر'],
        },
        date: { type: 'string', description: 'YYYY-MM-DD، والافتراضي اليوم' },
        account: { type: 'string', description: 'الحساب الذي طلع منه أو دخل له: اسمه أو آخر 4 أرقام البطاقة. بدونه يُحسب على الحساب الافتراضي' },
      },
      required: ['kind', 'amount'],
    },
  },
  account_balance: {
    description: 'يصحح رصيد حساب من حسابات {owner} (بنك أو بطاقة أو كاش أو ادخار) لما يقول رصيده الحين، مثل "رصيدي في الراجحي 4300". البطاقة المستحق عليها بالسالب.',
    input_schema: {
      type: 'object',
      properties: { account: { type: 'string', description: 'اسم الحساب أو آخر 4 أرقام' }, balance: { type: 'number' } },
      required: ['account', 'balance'],
    },
  },
  account_transfer: {
    description: 'يسجل تحويل بين حسابين لـ{owner} (مثل سداد البطاقة من البنك، أو تحويل لحساب الادخار). التحويل ما يُحسب مصروف.',
    input_schema: {
      type: 'object',
      properties: {
        from: { type: 'string' },
        to: { type: 'string' },
        amount: { type: 'number' },
        date: { type: 'string', description: 'YYYY-MM-DD، والافتراضي اليوم' },
      },
      required: ['from', 'to', 'amount'],
    },
  },
  finance_forecast: {
    description: 'يعرض توقع الشهور الجاية لـ{owner}: دخل ومصاريف وادخار كل شهر والرصيد المتوقع آخره، ومتى تخلص كل سلفة وكم قسط باقي.',
    input_schema: {
      type: 'object',
      properties: { months: { type: 'integer', description: '1 إلى 12، والافتراضي 6' } },
    },
  },
  plan_done: {
    description: 'يسجل أن بنداً من الخطة الثابتة حصل لهذا الشهر: وصل الراتب، دُفع الإيجار أو قسط، أو حُط الادخار. القسط يُخصم من سلفته تلقائياً. خذ رقمه من finance_status.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        amount: { type: 'number', description: 'فقط إذا اختلف عن مبلغ الخطة' },
        month: { type: 'string', description: 'YYYY-MM للشهر الذي يخصه البند، والافتراضي الحالي' },
      },
      required: ['id'],
    },
  },
  debt_add: {
    description: 'يسجل سلفة: lent إذا سلّف {owner} أحداً (له عنده فلوس)، borrowed إذا تسلّف {owner} من أحد. يذكّره البوت بها في موعدها. إذا كانت بالأقساط فاذكر القسط الشهري ويومه، فيدخل القسط خطة كل شهر ويتوقف عند السداد.',
    input_schema: {
      type: 'object',
      properties: {
        person: { type: 'string' },
        direction: { type: 'string', enum: ['lent', 'borrowed'] },
        amount: { type: 'number', description: 'المبلغ الكامل للسلفة' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD موعد الرد إن ذُكر، لغير الأقساط' },
        installmentAmount: { type: 'number', description: 'القسط الشهري إن كانت بالأقساط' },
        installmentDay: { type: 'integer', description: 'يوم القسط في الشهر من 1 إلى 31 إن ذُكر' },
        note: { type: 'string' },
      },
      required: ['person', 'direction', 'amount'],
    },
  },
  debt_payment: {
    description: 'يسجل سداد سلفة كلها أو جزء منها. خذ رقمها من finance_status. بدون amount تُسدد كاملة.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'integer' }, amount: { type: 'number' } },
      required: ['id'],
    },
  },
  realestate_status: {
    description: 'يعرض عقارات {owner}: كل عقار ووحداته بأرقامها، المستأجر وجواله والإيجار ومدة الدفع والعقد، الدفعات المتأخرة والجاية، والعقود اللي تخلص قريب، ومجموع المتوقع والمستلم هالشهر. استدعه قبل أي تعديل أو سؤال عن الإيجارات.',
    input_schema: { type: 'object', properties: {} },
  },
  property_save: {
    description: 'يضيف عقاراً (عمارة أو فيلا أو أرض) لـ{owner}، أو يعدّل اسمه ومدينته إذا أعطيت id. لإضافة شقة أو محل داخله استخدم unit_save مباشرة، وهو ينشئ العقار إذا ما كان موجوداً.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'رقم العقار للتعديل فقط' },
        name: { type: 'string', description: 'مثل: عمارة النخيل' },
        city: { type: 'string' },
      },
    },
  },
  unit_save: {
    description: 'يضيف وحدة (شقة أو محل أو دور) في عقار لـ{owner} مع المستأجر والإيجار، أو يعدّل وحدة موجودة إذا أعطيت id (يتغير بس اللي ترسله). مبلغ rent هو قيمة الدفعة الواحدة، مو السنوي إلا إذا الدفع سنوي. البوت يذكّر {owner} بمواعيد الدفع من بداية العقد. لا تخمن المبلغ أو التواريخ: اسأل عنها.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'رقم الوحدة للتعديل فقط' },
        property: { type: 'string', description: 'اسم العقار أو رقمه، للوحدة الجديدة' },
        label: { type: 'string', description: 'مثل: شقة 3 أو محل 1' },
        rent: { type: 'number', description: 'مبلغ الدفعة الواحدة بالريال' },
        period_months: { type: 'integer', enum: [1, 3, 4, 6, 12], description: 'كل كم شهر يدفع: 1 شهري، 3 ربع سنوي، 4 كل أربع شهور (3 دفعات بالسنة)، 6 نصف سنوي، 12 سنوي' },
        contract_start: { type: 'string', description: 'YYYY-MM-DD بداية العقد، ومنه تنحسب المواعيد' },
        contract_end: { type: 'string', description: 'YYYY-MM-DD نهاية العقد إن عُرفت' },
        tenant_name: { type: 'string' },
        tenant_phone: { type: 'string' },
        past_paid: { type: 'boolean', description: 'للوحدة الجديدة: false إذا فيه دفعات قبل اليوم ما استلمها. الافتراضي إنها مستلمة' },
      },
    },
  },
  rent_paid: {
    description: 'يسجل إن {owner} استلم إيجار وحدة، وينضاف دخل في المالية. بدون due_date ينسجل على أقدم دفعة ما استلمها. خذ رقم الوحدة من realestate_status.',
    input_schema: {
      type: 'object',
      properties: {
        unit_id: { type: 'integer' },
        due_date: { type: 'string', description: 'YYYY-MM-DD موعد الدفعة اللي استلمها إن حدده' },
        amount: { type: 'number', description: 'فقط إذا استلم مبلغاً غير الإيجار' },
        date: { type: 'string', description: 'YYYY-MM-DD يوم الاستلام، والافتراضي اليوم' },
      },
      required: ['unit_id'],
    },
  },
  realestate_delete: {
    guarded: true,
    description: 'يحذف عقاراً بكل وحداته، أو وحدة، أو يلغي استلام دفعة سجل بالغلط. قل لـ{owner} وش بتحذف بالضبط ونفذ بعد تأكيده في رسالة.',
    input_schema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['property', 'unit', 'payment'] }, id: { type: 'integer' } },
      required: ['kind', 'id'],
    },
  },
  find_message: {
    description: 'يبحث في آخر رسائل هذه المحادثة عن كلام سابق ويرد عليه مقتبساً، فيضغط الشخص الاقتباس ويرجع إليه.',
    input_schema: {
      type: 'object',
      properties: { question: { type: 'string', description: 'وصف الرسالة المطلوبة' } },
      required: ['question'],
    },
  },
  task_update: {
    description: 'يعدّل مهمة موجودة في موقع المهام: يقفلها (status completed)، أو يرجعها، أو يغير عنوانها أو موعدها أو أولويتها أو نوعها أو وصفها. حدد المهمة بعنوانها أو جزء منه، أو برقمها من task_list. لو رجع أن الوصف يطابق أكثر من مهمة فاسأل {owner} أيها.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'رقمه من task_list إن كان معروفاً' },
        title: { type: 'string', description: 'عنوان المهمة أو جزء منه' },
        changes: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] },
            title: { type: 'string' },
            due_date: { type: 'string', description: 'YYYY-MM-DD أو YYYY-MM-DDTHH:MM بالتوقيت المحلي، وnull لإزالته' },
            priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
            type: { type: 'string', enum: ['academic', 'project', 'personal_dev'] },
            description: { type: 'string' },
          },
        },
      },
      required: ['changes'],
    },
  },
  task_remove: {
    guarded: true,
    description: 'يؤرشف مهمة (archive، ترجع من صفحة الأرشيف) أو يحذفها نهائياً (delete). الأرشفة هي الافتراضية. قل لـ{owner} أي مهمة بالضبط، ونفذ بعد تأكيده في رسالة. الحذف النهائي فقط إذا طلبه صراحة.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: 'رقمه من task_list إن كان معروفاً' },
        title: { type: 'string', description: 'عنوان المهمة أو جزء منه' },
        mode: { type: 'string', enum: ['archive', 'delete'] },
      },
      required: ['mode'],
    },
  },
  transaction_fix: {
    description: 'يصحح عملية مالية سجلت غلط: يعدل مبلغها أو تاريخها أو عنوانها أو فئتها. حددها بالعنوان أو المبلغ أو التاريخ، أو latest للأحدث، أو رقمها من finance_status.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string' },
        amount: { type: 'number', description: 'المبلغ الحالي لتحديدها' },
        date: { type: 'string', description: 'تاريخها الحالي YYYY-MM-DD' },
        latest: { type: 'boolean' },
        changes: {
          type: 'object',
          properties: { amount: { type: 'number' }, date: { type: 'string' }, title: { type: 'string' }, category: { type: 'string' } },
        },
      },
      required: ['changes'],
    },
  },
  transaction_delete: {
    guarded: true,
    description: 'يحذف عملية مالية سجلت بالغلط. حددها مثل transaction_fix، وقل لـ{owner} أيها بالضبط ونفذ بعد تأكيده في رسالة.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'integer' }, title: { type: 'string' }, amount: { type: 'number' }, date: { type: 'string' }, latest: { type: 'boolean' } },
    },
  },
  plan_add: {
    description: 'يضيف بنداً ثابتاً لخطة {owner} المالية: دخل (income) مثل الراتب، أو التزام (expense) مثل الإيجار أو اشتراك، أو ادخار (saving) لهدف. day يوم الشهر، أو once_date لمرة وحدة.',
    input_schema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['income', 'expense', 'saving'] },
        title: { type: 'string' },
        amount: { type: 'number' },
        day: { type: 'integer', description: '1 إلى 31' },
        once_date: { type: 'string', description: 'YYYY-MM-DD' },
        category: { type: 'string' },
        goal: { type: 'string', description: 'اسم هدف الادخار للبنود من نوع saving' },
      },
      required: ['kind', 'title', 'amount'],
    },
  },
  plan_stop: {
    guarded: true,
    description: 'يوقف بنداً ثابتاً من الخطة من هذا الشهر، وتبقى الشهور السابقة كما هي. حدده بعنوانه أو رقمه من finance_status، ونفذ بعد تأكيد {owner}.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'integer' }, title: { type: 'string' } },
    },
  },
  plan_update: {
    description: 'يعدّل بنداً ثابتاً في الخطة: المبلغ أو يوم الشهر أو العنوان أو التاريخ لمرة وحدة، أو next_month للدخل الذي يُحسب في ميزانية الشهر الجاي (مثل مكافأة يوم 27). حدده بعنوانه أو رقمه من finance_status.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        title: { type: 'string', description: 'عنوان البند الحالي أو جزء منه' },
        changes: {
          type: 'object',
          properties: {
            amount: { type: 'number' },
            day: { type: 'integer', description: '1 إلى 31' },
            title: { type: 'string' },
            once_date: { type: 'string', description: 'YYYY-MM-DD' },
            next_month: { type: 'boolean' },
          },
        },
      },
      required: ['changes'],
    },
  },
  plan_delete: {
    guarded: true,
    description: 'يحذف بنداً من الخطة نهائياً من كل الشهور (العمليات المسجلة منه تبقى). للإيقاف من هذا الشهر فقط استخدم plan_stop. قل لـ{owner} أي بند بالضبط ونفذ بعد تأكيده في رسالة.',
    input_schema: {
      type: 'object',
      properties: { id: { type: 'integer' }, title: { type: 'string' } },
    },
  },
  budget_set: {
    description: 'يحدد ميزانية شهرية لفئة صرف (مثل مطاعم أو بنزين)، أو يلغيها بدون amount.',
    input_schema: {
      type: 'object',
      properties: { category: { type: 'string' }, amount: { type: 'number' } },
      required: ['category'],
    },
  },
  goal_add: {
    description: 'يضيف هدف ادخار جديداً.',
    input_schema: {
      type: 'object',
      properties: { title: { type: 'string' }, target: { type: 'number' }, target_date: { type: 'string', description: 'YYYY-MM-DD' } },
      required: ['title'],
    },
  },
  goal_move: {
    description: 'يضيف مبلغاً لهدف ادخار (amount موجب) أو يسحب منه (سالب). حدد الهدف بعنوانه.',
    input_schema: {
      type: 'object',
      properties: { title: { type: 'string' }, amount: { type: 'number' }, date: { type: 'string', description: 'YYYY-MM-DD، والافتراضي اليوم' } },
      required: ['title', 'amount'],
    },
  },
  send_copyable: {
    description: 'يرسل نصاً جاهزاً للنسخ أو التحويل في رسالة لحالها، بدون "كلود:" في أولها وبدون أي كلام منك. استخدمه لما يطلب أحد رسالة أو إيميل أو رد جاهز "لحاله" أو "للنسخ" أو "بدون كلامك". ضع في text النص النهائي فقط، ثم اكتب في ردك @@NONE فقط ولا تكرر النص.',
    input_schema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'النص النهائي كما يُنسخ، بدون مقدمة أو تعليق' } },
      required: ['text'],
    },
  },
  read_conversations: {
    untrusted: true,
    description: 'يقرأ محادثات رقم {owner}: بدون number يعرض قائمة المحادثات وآخر رسالة في كل منها، وأسماء كل القروبات ومعرفاتها. مع number (رقم، أو اسم القروب، أو معرفه) يعرض آخر رسائلها.',
    input_schema: {
      type: 'object',
      properties: { number: { type: 'string' } },
    },
  },
  send_whatsapp: {
    guarded: true,
    description: 'يرسل رسالة واتساب من رقم {owner} إلى شخص أو قروب. استخدمه فقط بأمر صريح من {owner}، وإذا صغت النص بنفسك فاعرضه عليه أولاً.',
    input_schema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'رقم المستلم، أو اسم القروب، أو معرف القروب' },
        message: { type: 'string' },
      },
      required: ['to', 'message'],
    },
  },
  send_file: {
    guarded: true,
    description: 'يرسل من رقم {owner} آخر ملف أو صورة وصلت في هذه المحادثة (PDF أو Word أو أي ملف) كما هي إلى شخص أو قروب، مع تعليق اختياري يظهر مع الملف. استخدمه فقط بأمر صريح من {owner}، وإذا صغت التعليق بنفسك فاعرضه عليه أولاً. إذا ما وصل ملف فاطلب منه يرسله هنا.',
    input_schema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: 'رقم المستلم، أو اسم القروب، أو معرف القروب' },
        caption: { type: 'string', description: 'نص يظهر مع الملف، أو فاضي' },
      },
      required: ['to'],
    },
  },
  remember: {
    description: 'يحفظ معلومة دائمة تخص هذه المحادثة، مثل تفضيل أو اسم أو قرار، لتبقى معك بعد أن تخرج من الرسائل الأخيرة.',
    input_schema: {
      type: 'object',
      properties: { fact: { type: 'string' } },
      required: ['fact'],
    },
  },
  forget: {
    description: 'يحذف معلومة محفوظة برقمها في قائمة المعلومات المحفوظة.',
    input_schema: {
      type: 'object',
      properties: { number: { type: 'integer' } },
      required: ['number'],
    },
  },
};
