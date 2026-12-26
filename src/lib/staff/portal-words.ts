/**
 * TEAM-8 — the staff app in six languages. The one words file: every page of the app puts its words here.
 *
 * HOW TO ADD WORDS. The key is the English sentence itself, so a page still reads as English and a missing one falls back to it:
 *     const { w, day, times } = useWords()          // components/staff-app/words.tsx
 *     w('You have {n} shifts this week', { n: 3 })
 * Add the sentence to your page's block below with its five translations, in this order: Simplified Chinese, Hindi, Vietnamese, Arabic, Nepali. Keep every {name}.
 * One and many are two sentences ('1 shift' and '{n} shifts'). A sentence the server writes is put into the language by `known`, which matches it here,
 * {names} and all. Dates and times go through `day` and `times`, never through a sentence.
 *
 * MACHINE-MADE, 26 Dec 2026: written by Aria's builder, not by a native speaker. They need a native check, wages and leave words first.
 * What stays English on purpose: names, a message somebody typed (Translate is a tap), and an agreement a person signs. Never add allergen or dietary words.
 */
export type Lang = 'en' | 'zh' | 'hi' | 'vi' | 'ar' | 'ne'
export const LANGS: ReadonlyArray<{ code: Lang; label: string; dir: 'ltr' | 'rtl'; locale: string; /** The same language in the chat's Translate. */ chat: string }> = [
  { code: 'en', label: 'English', dir: 'ltr', locale: 'en-AU', chat: 'en-AU' }, { code: 'zh', label: '简体中文', dir: 'ltr', locale: 'zh-CN', chat: 'zh' }, { code: 'hi', label: 'हिन्दी', dir: 'ltr', locale: 'hi-IN-u-nu-latn', chat: 'hi' },
  { code: 'vi', label: 'Tiếng Việt', dir: 'ltr', locale: 'vi-VN', chat: 'vi' }, { code: 'ar', label: 'العربية', dir: 'rtl', locale: 'ar-u-nu-latn', chat: 'ar' }, { code: 'ne', label: 'नेपाली', dir: 'ltr', locale: 'ne-NP-u-nu-latn', chat: 'ne' },
]
export const LANG_KEY = 'aria-staff-lang'
export const readLang = (raw: unknown): Lang => (LANGS.some(l => l.code === raw) ? raw as Lang : 'en')
export const langOf = (l: Lang) => LANGS.find(x => x.code === l)!

type Five = readonly [zh: string, hi: string, vi: string, ar: string, ne: string]
type Block = Record<string, Five>
const block = <B extends Block>(b: B) => b

/** The tabs, buttons and messages every page shares. */
const SHARED = block({
  'Home': ['首页', 'होम', 'Trang chủ', 'الرئيسية', 'गृहपृष्ठ'],
  'Shifts': ['班次', 'शिफ्ट', 'Ca làm', 'الورديات', 'शिफ्टहरू'],
  'Hours': ['工时', 'घंटे', 'Giờ làm', 'الساعات', 'घण्टा'],
  'Wallet': ['钱包', 'वॉलेट', 'Ví', 'المحفظة', 'वालेट'],
  'Inbox': ['收件箱', 'इनबॉक्स', 'Hộp thư', 'الوارد', 'इनबक्स'],
  'More': ['更多', 'और', 'Thêm', 'المزيد', 'थप'],
  'Staff app': ['员工应用', 'स्टाफ ऐप', 'Ứng dụng nhân viên', 'تطبيق الموظفين', 'कर्मचारी एप'],
  '{n} new': ['{n} 条新消息', '{n} नए', '{n} mới', '{n} جديد', '{n} नयाँ'],
  'Sign out': ['退出登录', 'साइन आउट', 'Đăng xuất', 'تسجيل الخروج', 'साइन आउट'],
  'Your shifts': ['你的班次', 'आपकी शिफ्ट', 'Ca làm của bạn', 'ورديّاتك', 'तपाईंका शिफ्टहरू'],
  'Try again': ['重试', 'फिर कोशिश करें', 'Thử lại', 'حاول مرة أخرى', 'फेरि प्रयास गर्नुहोस्'],
  'Saving…': ['正在保存…', 'सेव हो रहा है…', 'Đang lưu…', 'جارٍ الحفظ…', 'सेभ हुँदैछ…'],
  'Loading': ['正在加载', 'लोड हो रहा है', 'Đang tải', 'جارٍ التحميل', 'लोड हुँदैछ'],
  'Close': ['关闭', 'बंद करें', 'Đóng', 'إغلاق', 'बन्द गर्नुहोस्'],
  'Save': ['保存', 'सेव करें', 'Lưu', 'حفظ', 'सेभ गर्नुहोस्'],
  'Saved.': ['已保存。', 'सेव हो गया।', 'Đã lưu.', 'تم الحفظ.', 'सेभ भयो।'],
  'Cancel': ['取消', 'रद्द करें', 'Hủy', 'إلغاء', 'रद्द गर्नुहोस्'],
  'Change': ['更改', 'बदलें', 'Thay đổi', 'تغيير', 'बदल्नुहोस्'],
  'Remove': ['移除', 'हटाएँ', 'Xóa', 'إزالة', 'हटाउनुहोस्'],
  'Yes': ['是', 'हाँ', 'Có', 'نعم', 'हो'],
  'No': ['否', 'नहीं', 'Không', 'لا', 'होइन'],
  'Today': ['今天', 'आज', 'Hôm nay', 'اليوم', 'आज'],
  'Tomorrow': ['明天', 'कल', 'Ngày mai', 'غدًا', 'भोलि'],
  'Unknown': ['未知', 'पता नहीं', 'Không rõ', 'غير معروف', 'थाहा छैन'],
  'about {amount}': ['约 {amount}', 'लगभग {amount}', 'khoảng {amount}', 'حوالي {amount}', 'लगभग {amount}'],
  '{what} could not be loaded.': ['{what}无法加载。', '{what} लोड नहीं हो सका।', 'Không tải được {what}.', 'تعذّر تحميل {what}.', '{what} लोड हुन सकेन।'],
  'Check your signal. Nothing has been lost.': ['请检查信号。没有丢失任何内容。', 'अपना सिग्नल जाँचें। कुछ भी खोया नहीं है।', 'Hãy kiểm tra sóng. Không mất dữ liệu nào.', 'تحقّق من الإشارة. لم يُفقد أي شيء.', 'आफ्नो सिग्नल जाँच्नुहोस्। केही हराएको छैन।'],
  'This could not be refreshed, so it may be out of date.': ['无法刷新，内容可能不是最新的。', 'यह ताज़ा नहीं हो सका, इसलिए पुराना हो सकता है।', 'Không thể làm mới nên thông tin có thể đã cũ.', 'تعذّر التحديث، لذا قد تكون المعلومات قديمة.', 'यो ताजा हुन सकेन, त्यसैले पुरानो हुन सक्छ।'],
  'No connection. Check your signal and try again.': ['没有网络。请检查信号后重试。', 'कनेक्शन नहीं है। सिग्नल जाँचें और फिर कोशिश करें।', 'Không có kết nối. Kiểm tra sóng rồi thử lại.', 'لا يوجد اتصال. تحقّق من الإشارة وحاول مرة أخرى.', 'जडान छैन। सिग्नल जाँचेर फेरि प्रयास गर्नुहोस्।'],
  'That did not save. Please try again.': ['没有保存成功。请重试。', 'यह सेव नहीं हुआ। कृपया फिर कोशिश करें।', 'Chưa lưu được. Vui lòng thử lại.', 'لم يتم الحفظ. حاول مرة أخرى من فضلك.', 'त्यो सेभ भएन। कृपया फेरि प्रयास गर्नुहोस्।'],
  'No answer yet, so this may or may not have gone through. Check before you send it again.': ['还没有收到答复，可能已提交，也可能没有。重新发送前请先确认。', 'अभी कोई जवाब नहीं, इसलिए यह गया भी हो सकता है और नहीं भी। दोबारा भेजने से पहले जाँच लें।', 'Chưa có phản hồi nên có thể đã gửi hoặc chưa. Hãy kiểm tra trước khi gửi lại.', 'لا رد بعد، فقد يكون وصل أو لم يصل. تحقّق قبل أن ترسله مرة أخرى.', 'अझै जवाफ आएको छैन, त्यसैले गएको हुन पनि सक्छ नहुन पनि सक्छ। फेरि पठाउनुअघि जाँच्नुहोस्।'],
  'You have been signed out. Sign in and try again.': ['你已退出登录。请登录后重试。', 'आप साइन आउट हो गए हैं। साइन इन करके फिर कोशिश करें।', 'Bạn đã bị đăng xuất. Hãy đăng nhập rồi thử lại.', 'تم تسجيل خروجك. سجّل الدخول وحاول مرة أخرى.', 'तपाईं साइन आउट हुनुभयो। साइन इन गरेर फेरि प्रयास गर्नुहोस्।'],
  'Your login isn’t on a team yet. Ask your manager for an invite.': ['你的账号还没有加入团队。请向经理索取邀请。', 'आपका लॉगिन अभी किसी टीम में नहीं है। अपने मैनेजर से निमंत्रण माँगें।', 'Tài khoản của bạn chưa thuộc nhóm nào. Hãy xin quản lý lời mời.', 'حسابك غير مضاف إلى فريق بعد. اطلب دعوة من مديرك.', 'तपाईंको लगइन अझै कुनै टोलीमा छैन। आफ्नो म्यानेजरसँग निमन्त्रणा माग्नुहोस्।'],
  'No connection. This is what loaded last. You can still clock in and out.': ['没有网络。这是上次加载的内容。你仍然可以打卡上下班。', 'कनेक्शन नहीं है। यह पिछली बार लोड हुई जानकारी है। आप अब भी क्लॉक इन और आउट कर सकते हैं।', 'Không có kết nối. Đây là nội dung tải lần trước. Bạn vẫn có thể chấm công vào và ra.', 'لا يوجد اتصال. هذا آخر ما تم تحميله. ما زال بإمكانك تسجيل الحضور والانصراف.', 'जडान छैन। यो पछिल्लो पटक लोड भएको जानकारी हो। तपाईं अझै क्लक इन र आउट गर्न सक्नुहुन्छ।'],
  /* The kinds of day on a day strip. Short: each sits under a date. */
  'Work': ['上班', 'काम', 'Làm', 'عمل', 'काम'],
  'Leave': ['休假', 'छुट्टी', 'Phép', 'إجازة', 'बिदा'],
  "Can't": ['不能', 'नहीं', 'Bận', 'لا أقدر', 'सक्दिनँ'],
  'Off': ['休息', 'ऑफ', 'Nghỉ', 'راحة', 'छुट्टी'],
})

/** Inbox and chat: Inbox.tsx, Chat.tsx, Notices.tsx. */
const INBOX = block({
  'Language': ['语言', 'भाषा', 'Ngôn ngữ', 'اللغة', 'भाषा'],
  'The chat': ['聊天', 'चैट', 'Cuộc trò chuyện', 'المحادثة', 'च्याट'],
  'Everyone': ['所有人', 'सभी', 'Mọi người', 'الجميع', 'सबै जना'],
  'You': ['你', 'आप', 'Bạn', 'أنت', 'तपाईं'],
  'Nothing said yet': ['还没有消息', 'अभी कोई संदेश नहीं', 'Chưa có tin nhắn', 'لا رسائل بعد', 'अझै कुनै सन्देश छैन'],
  '{n} to read and confirm': ['{n} 条需要阅读并确认', '{n} पढ़कर पुष्टि करनी है', '{n} mục cần đọc và xác nhận', '{n} للقراءة والتأكيد', '{n} पढेर पुष्टि गर्न बाँकी'],
  'Team chat': ['团队聊天', 'टीम चैट', 'Trò chuyện nhóm', 'محادثة الفريق', 'टोली च्याट'],
  'Everyone, groups and one-to-one. Tap Translate on any message to read it in your language.': ['所有人、群组和一对一聊天。点任意消息的“翻译”，即可用你的语言阅读。', 'सभी, ग्रुप और एक-से-एक। किसी भी संदेश को अपनी भाषा में पढ़ने के लिए अनुवाद दबाएँ।', 'Mọi người, nhóm và trò chuyện riêng. Chạm Dịch ở bất kỳ tin nhắn nào để đọc bằng ngôn ngữ của bạn.', 'الجميع والمجموعات والمحادثات الفردية. اضغط ترجمة على أي رسالة لقراءتها بلغتك.', 'सबै जना, समूह र एक-एक। कुनै पनि सन्देश आफ्नो भाषामा पढ्न अनुवाद थिच्नुहोस्।'],
  'New chat': ['新聊天', 'नई चैट', 'Trò chuyện mới', 'محادثة جديدة', 'नयाँ च्याट'],
  'Poll': ['投票', 'पोल', 'Bình chọn', 'استطلاع', 'मतदान'],
  'Polls': ['投票', 'पोल', 'Bình chọn', 'الاستطلاعات', 'मतदान'],
  'Say thanks': ['表示感谢', 'धन्यवाद दें', 'Gửi lời cảm ơn', 'قل شكرًا', 'धन्यवाद भन्नुहोस्'],
  'Thanks. No name is kept with your answer.': ['谢谢。你的回答不会记录姓名。', 'धन्यवाद। आपके जवाब के साथ कोई नाम नहीं रखा जाता।', 'Cảm ơn. Câu trả lời của bạn không lưu tên.', 'شكرًا. لا يُحفظ أي اسم مع إجابتك.', 'धन्यवाद। तपाईंको जवाफसँग कुनै नाम राखिँदैन।'],
  'How the team’s weeks were': ['团队每周感受', 'टीम के हफ़्ते कैसे रहे', 'Các tuần của nhóm thế nào', 'كيف كانت أسابيع الفريق', 'टोलीका हप्ता कस्ता रहे'],
  'Week of {day}': ['{day} 这一周', '{day} वाला हफ़्ता', 'Tuần của {day}', 'أسبوع {day}', '{day} को हप्ता'],
  '{n} out of 4': ['{n}（满分 4）', '4 में से {n}', '{n} trên 4', '{n} من 4', '4 मध्ये {n}'],
  '{n} answers': ['{n} 份回答', '{n} जवाब', '{n} câu trả lời', '{n} إجابات', '{n} जवाफ'],
  'Shown after the week ends, and only when four or more people answered. No names are kept.': ['一周结束后，且至少四人回答时才显示。不记录姓名。', 'हफ़्ता ख़त्म होने के बाद, और चार या ज़्यादा लोगों के जवाब देने पर ही दिखता है। कोई नाम नहीं रखा जाता।', 'Chỉ hiện sau khi hết tuần và khi có từ bốn người trả lời. Không lưu tên.', 'يظهر بعد انتهاء الأسبوع، وفقط عندما يجيب أربعة أشخاص أو أكثر. لا تُحفظ الأسماء.', 'हप्ता सकिएपछि, र चार वा बढी जनाले जवाफ दिएमा मात्र देखिन्छ। कुनै नाम राखिँदैन।'],
  'Poll started. Everyone can vote here.': ['投票已开始。大家都可以在这里投票。', 'पोल शुरू हो गया। सभी यहाँ वोट कर सकते हैं।', 'Đã bắt đầu bình chọn. Mọi người có thể bỏ phiếu ở đây.', 'بدأ الاستطلاع. يمكن للجميع التصويت هنا.', 'मतदान सुरु भयो। सबैले यहाँ मत दिन सक्छन्।'],
  'Thanks posted to everyone.': ['感谢已发给所有人。', 'धन्यवाद सभी को भेज दिया गया।', 'Đã gửi lời cảm ơn tới mọi người.', 'نُشر الشكر للجميع.', 'धन्यवाद सबैलाई पठाइयो।'],
  'Nobody else is on the team yet.': ['团队里还没有其他人。', 'टीम में अभी कोई और नहीं है।', 'Nhóm chưa có ai khác.', 'لا يوجد أحد آخر في الفريق بعد.', 'टोलीमा अझै अरू कोही छैन।'],
  'Make a group': ['创建群组', 'ग्रुप बनाएँ', 'Tạo nhóm', 'أنشئ مجموعة', 'समूह बनाउनुहोस्'],
  'No connection. Showing what loaded last.': ['没有网络。显示上次加载的内容。', 'कनेक्शन नहीं है। पिछली बार लोड हुई जानकारी दिख रही है।', 'Không có kết nối. Đang hiện nội dung tải lần trước.', 'لا يوجد اتصال. يُعرض آخر ما تم تحميله.', 'जडान छैन। पछिल्लो पटक लोड भएको देखाइँदैछ।'],
  'That photo could not be opened. Try another one.': ['无法打开这张照片。请换一张。', 'वह फ़ोटो नहीं खुल सकी। दूसरी आज़माएँ।', 'Không mở được ảnh đó. Hãy thử ảnh khác.', 'تعذّر فتح تلك الصورة. جرّب صورة أخرى.', 'त्यो फोटो खुल्न सकेन। अर्को प्रयास गर्नुहोस्।'],
  'Back': ['返回', 'वापस', 'Quay lại', 'رجوع', 'पछाडि'],
  'Earlier messages': ['更早的消息', 'पुराने संदेश', 'Tin nhắn cũ hơn', 'رسائل أقدم', 'पुराना सन्देशहरू'],
  'Nothing here yet. Say hello.': ['这里还没有内容。打个招呼吧。', 'यहाँ अभी कुछ नहीं है। नमस्ते कहें।', 'Chưa có gì ở đây. Hãy gửi lời chào.', 'لا شيء هنا بعد. ألقِ التحية.', 'यहाँ अझै केही छैन। नमस्ते भन्नुहोस्।'],
  'Only the two of you see this in the app.': ['在应用里只有你们两人能看到。', 'ऐप में यह सिर्फ़ आप दोनों को दिखता है।', 'Trong ứng dụng chỉ hai bạn thấy nội dung này.', 'في التطبيق لا يرى هذا سواكما.', 'एपमा यो तपाईं दुई जनाले मात्र देख्नुहुन्छ।'],
  'handover': ['交接', 'हैंडओवर', 'bàn giao', 'تسليم', 'हस्तान्तरण'],
  'Must read': ['必读', 'ज़रूर पढ़ें', 'Bắt buộc đọc', 'قراءة إلزامية', 'अनिवार्य पढ्नुपर्ने'],
  'Message removed': ['消息已删除', 'संदेश हटाया गया', 'Tin nhắn đã bị xóa', 'أُزيلت الرسالة', 'सन्देश हटाइयो'],
  'translated by Aria': ['由 Aria 翻译', 'Aria द्वारा अनुवाद', 'do Aria dịch', 'ترجمة Aria', 'Aria ले अनुवाद गरेको'],
  'You confirmed you read this': ['你已确认读过', 'आपने पढ़ने की पुष्टि कर दी है', 'Bạn đã xác nhận đã đọc', 'أكّدت أنك قرأت هذا', 'तपाईंले पढेको पुष्टि गर्नुभयो'],
  'I have read this': ['我已阅读', 'मैंने यह पढ़ लिया है', 'Tôi đã đọc', 'لقد قرأت هذا', 'मैले यो पढेँ'],
  'Translating…': ['正在翻译…', 'अनुवाद हो रहा है…', 'Đang dịch…', 'جارٍ الترجمة…', 'अनुवाद हुँदैछ…'],
  'Translate': ['翻译', 'अनुवाद', 'Dịch', 'ترجمة', 'अनुवाद'],
  'Remove for everyone': ['为所有人删除', 'सभी के लिए हटाएँ', 'Xóa với mọi người', 'إزالة للجميع', 'सबैका लागि हटाउनुहोस्'],
  'More for this message': ['此消息的更多操作', 'इस संदेश के और विकल्प', 'Tùy chọn khác cho tin nhắn này', 'المزيد لهذه الرسالة', 'यो सन्देशका थप विकल्प'],
  'Photo for the chat': ['聊天照片', 'चैट के लिए फ़ोटो', 'Ảnh cho cuộc trò chuyện', 'صورة للمحادثة', 'च्याटका लागि फोटो'],
  'Add a photo': ['添加照片', 'फ़ोटो जोड़ें', 'Thêm ảnh', 'أضف صورة', 'फोटो थप्नुहोस्'],
  'Message': ['消息', 'संदेश', 'Tin nhắn', 'رسالة', 'सन्देश'],
  'Send': ['发送', 'भेजें', 'Gửi', 'إرسال', 'पठाउनुहोस्'],
  'Your language': ['你的语言', 'आपकी भाषा', 'Ngôn ngữ của bạn', 'لغتك', 'तपाईंको भाषा'],
  'Translate will use this from now on. The original message always stays.': ['以后“翻译”会使用这种语言。原消息始终保留。', 'अब से अनुवाद इसी भाषा में होगा। मूल संदेश हमेशा रहता है।', 'Từ nay Dịch sẽ dùng ngôn ngữ này. Tin nhắn gốc luôn được giữ lại.', 'ستُستخدم هذه اللغة في الترجمة من الآن. تبقى الرسالة الأصلية دائمًا.', 'अबदेखि अनुवाद यही भाषामा हुन्छ। मूल सन्देश सधैँ रहन्छ।'],
  'The owner will do what wins.': ['老板会按投票结果执行。', 'मालिक वही करेंगे जो जीतेगा।', 'Chủ quán sẽ làm theo kết quả thắng.', 'سينفّذ المالك الخيار الفائز.', 'जुन जित्छ, मालिकले त्यही गर्नुहुन्छ।'],
  '{n} voted': ['{n} 人已投票', '{n} ने वोट किया', '{n} người đã bình chọn', 'صوّت {n}', '{n} जनाले मत दिए'],
  'voting has ended': ['投票已结束', 'वोटिंग ख़त्म हो गई', 'đã hết hạn bình chọn', 'انتهى التصويت', 'मतदान सकियो'],
  'open until {time}': ['截止 {time}', '{time} तक खुला', 'mở đến {time}', 'مفتوح حتى {time}', '{time} सम्म खुला'],
  'How was this week?': ['这周怎么样？', 'यह हफ़्ता कैसा रहा?', 'Tuần này thế nào?', 'كيف كان هذا الأسبوع؟', 'यो हप्ता कस्तो रह्यो?'],
  'No name is kept with your answer. The team’s average shows after the week ends, and only if four or more people answered.': ['你的回答不会记录姓名。一周结束后才显示团队平均值，且至少要四人回答。', 'आपके जवाब के साथ कोई नाम नहीं रखा जाता। टीम का औसत हफ़्ता ख़त्म होने पर, और चार या ज़्यादा जवाब होने पर ही दिखता है।', 'Câu trả lời của bạn không lưu tên. Điểm trung bình của nhóm chỉ hiện sau khi hết tuần và khi có từ bốn người trả lời.', 'لا يُحفظ أي اسم مع إجابتك. يظهر متوسط الفريق بعد انتهاء الأسبوع، وفقط إذا أجاب أربعة أشخاص أو أكثر.', 'तपाईंको जवाफसँग कुनै नाम राखिँदैन। टोलीको औसत हप्ता सकिएपछि, र चार वा बढी जनाले जवाफ दिएमा मात्र देखिन्छ।'],
  'Great': ['很好', 'बहुत अच्छा', 'Tuyệt vời', 'رائع', 'धेरै राम्रो'],
  'Good': ['不错', 'अच्छा', 'Tốt', 'جيد', 'राम्रो'],
  'Not great': ['一般', 'ठीक नहीं', 'Không tốt lắm', 'ليس جيدًا', 'त्यति राम्रो छैन'],
  'Rough': ['很难', 'मुश्किल', 'Vất vả', 'صعب', 'गाह्रो'],
  'New group': ['新群组', 'नया ग्रुप', 'Nhóm mới', 'مجموعة جديدة', 'नयाँ समूह'],
  'Name of the group': ['群组名称', 'ग्रुप का नाम', 'Tên nhóm', 'اسم المجموعة', 'समूहको नाम'],
  'Who is in it': ['成员', 'इसमें कौन है', 'Thành viên', 'من فيها', 'यसमा को को छन्'],
  'Make the group': ['创建', 'ग्रुप बनाएँ', 'Tạo nhóm', 'أنشئ المجموعة', 'समूह बनाउनुहोस्'],
  'New poll': ['新投票', 'नया पोल', 'Bình chọn mới', 'استطلاع جديد', 'नयाँ मतदान'],
  'Question': ['问题', 'सवाल', 'Câu hỏi', 'السؤال', 'प्रश्न'],
  'Answer {n} (optional)': ['选项 {n}（可不填）', 'जवाब {n} (वैकल्पिक)', 'Lựa chọn {n} (không bắt buộc)', 'الإجابة {n} (اختياري)', 'जवाफ {n} (ऐच्छिक)'],
  'Answer {n}': ['选项 {n}', 'जवाब {n}', 'Lựa chọn {n}', 'الإجابة {n}', 'जवाफ {n}'],
  'Open for': ['开放时间', 'कितने समय खुला', 'Mở trong', 'مفتوح لمدة', 'कति समय खुला'],
  '1 day': ['1 天', '1 दिन', '1 ngày', 'يوم واحد', '1 दिन'],
  '{n} days': ['{n} 天', '{n} दिन', '{n} ngày', '{n} أيام', '{n} दिन'],
  'Start the poll': ['开始投票', 'पोल शुरू करें', 'Bắt đầu bình chọn', 'ابدأ الاستطلاع', 'मतदान सुरु गर्नुहोस्'],
  'One a day, so it means something. Everyone sees it.': ['每天一次，这样更有意义。大家都能看到。', 'दिन में एक, ताकि उसका मतलब रहे। सभी इसे देखते हैं।', 'Mỗi ngày một lần để có ý nghĩa. Mọi người đều thấy.', 'مرة واحدة في اليوم ليكون لها معنى. يراها الجميع.', 'दिनको एउटा, ताकि त्यसको अर्थ रहोस्। सबैले देख्छन्।'],
  'To': ['给', 'किसे', 'Gửi tới', 'إلى', 'कसलाई'],
  'For what (optional)': ['为了什么（可不填）', 'किस बात के लिए (वैकल्पिक)', 'Vì điều gì (không bắt buộc)', 'على ماذا (اختياري)', 'केका लागि (ऐच्छिक)'],
  'Your messages': ['你的消息', 'आपके संदेश', 'Tin nhắn của bạn', 'رسائلك', 'तपाईंका सन्देशहरू'],
  'How many new messages you have': ['新消息数量', 'नए संदेशों की संख्या', 'Số tin nhắn mới', 'عدد رسائلك الجديدة', 'नयाँ सन्देशको संख्या'],
  'Nothing new': ['没有新内容', 'कुछ नया नहीं', 'Không có gì mới', 'لا جديد', 'नयाँ केही छैन'],
  'Mark notices read': ['通知全部已读', 'सूचनाएँ पढ़ी हुई करें', 'Đánh dấu đã đọc thông báo', 'تعليم الإشعارات كمقروءة', 'सूचनाहरू पढिएको बनाउनुहोस्'],
  'Messages and notices': ['消息和通知', 'संदेश और सूचनाएँ', 'Tin nhắn và thông báo', 'الرسائل والإشعارات', 'सन्देश र सूचनाहरू'],
  'Urgent': ['紧急', 'ज़रूरी', 'Khẩn', 'عاجل', 'अत्यावश्यक'],
  'Show {n} older': ['显示更早的 {n} 条', '{n} पुराने दिखाएँ', 'Hiện {n} mục cũ hơn', 'عرض {n} أقدم', '{n} पुराना देखाउनुहोस्'],
  'No messages yet': ['还没有消息', 'अभी कोई संदेश नहीं', 'Chưa có tin nhắn', 'لا رسائل بعد', 'अझै कुनै सन्देश छैन'],
  'Your roster, answers to your requests and messages from work show here.': ['排班、申请答复和工作消息会显示在这里。', 'आपका रोस्टर, आपके अनुरोधों के जवाब और काम के संदेश यहाँ दिखते हैं।', 'Lịch làm việc, trả lời yêu cầu và tin nhắn công việc hiện ở đây.', 'يظهر هنا جدولك والردود على طلباتك ورسائل العمل.', 'तपाईंको रोस्टर, अनुरोधका जवाफ र कामका सन्देश यहाँ देखिन्छन्।'],
  'Please read and confirm': ['请阅读并确认', 'कृपया पढ़कर पुष्टि करें', 'Vui lòng đọc và xác nhận', 'يرجى القراءة والتأكيد', 'कृपया पढेर पुष्टि गर्नुहोस्'],
  'Handbook': ['员工手册', 'हैंडबुक', 'Sổ tay', 'الدليل', 'हातेपुस्तिका'],
  'Read all of it': ['阅读全文', 'पूरा पढ़ें', 'Đọc toàn bộ', 'اقرأه كاملًا', 'पूरै पढ्नुहोस्'],
  'Your phone notification settings': ['手机通知设置', 'फ़ोन सूचना सेटिंग', 'Cài đặt thông báo trên điện thoại', 'إعدادات إشعارات هاتفك', 'फोन सूचना सेटिङ'],
  'Notifications are blocked for this app in your phone settings. Allow them there, then try again.': ['手机设置里屏蔽了本应用的通知。请在那里允许，然后重试。', 'फ़ोन की सेटिंग में इस ऐप की सूचनाएँ बंद हैं। वहाँ चालू करें, फिर कोशिश करें।', 'Thông báo của ứng dụng đang bị chặn trong cài đặt điện thoại. Hãy cho phép rồi thử lại.', 'إشعارات هذا التطبيق محظورة في إعدادات هاتفك. اسمح بها هناك ثم حاول مرة أخرى.', 'फोन सेटिङमा यो एपका सूचना रोकिएका छन्। त्यहाँ अनुमति दिनुहोस्, अनि फेरि प्रयास गर्नुहोस्।'],
  'This phone could not switch notifications on. Add the app to your home screen first, then try again.': ['这部手机无法打开通知。请先把应用添加到主屏幕，然后重试。', 'इस फ़ोन पर सूचनाएँ चालू नहीं हो सकीं। पहले ऐप को होम स्क्रीन पर जोड़ें, फिर कोशिश करें।', 'Điện thoại này không bật được thông báo. Hãy thêm ứng dụng vào màn hình chính trước rồi thử lại.', 'تعذّر تشغيل الإشعارات على هذا الهاتف. أضف التطبيق إلى الشاشة الرئيسية أولًا ثم حاول مرة أخرى.', 'यो फोनमा सूचना खोल्न सकिएन। पहिले एपलाई होम स्क्रिनमा थप्नुहोस्, अनि फेरि प्रयास गर्नुहोस्।'],
  'Notifications are on for this phone': ['这部手机已开启通知', 'इस फ़ोन पर सूचनाएँ चालू हैं', 'Điện thoại này đã bật thông báo', 'الإشعارات مفعّلة على هذا الهاتف', 'यो फोनमा सूचना खुला छ'],
  'Get these on your phone': ['在手机上接收', 'इन्हें अपने फ़ोन पर पाएँ', 'Nhận trên điện thoại', 'استلمها على هاتفك', 'यी आफ्नो फोनमा पाउनुहोस्'],
  'Your roster, shift changes and answers to your requests.': ['排班、班次变动和申请答复。', 'आपका रोस्टर, शिफ्ट के बदलाव और आपके अनुरोधों के जवाब।', 'Lịch làm việc, thay đổi ca và trả lời yêu cầu của bạn.', 'جدولك وتغييرات الورديات والردود على طلباتك.', 'तपाईंको रोस्टर, शिफ्टका परिवर्तन र अनुरोधका जवाफ।'],
  'Turn off': ['关闭通知', 'बंद करें', 'Tắt', 'إيقاف', 'बन्द गर्नुहोस्'],
  'Turn on': ['开启', 'चालू करें', 'Bật', 'تشغيل', 'खोल्नुहोस्'],
  'When may your phone buzz?': ['手机何时可以提醒？', 'आपका फ़ोन कब बज सकता है?', 'Khi nào điện thoại được báo?', 'متى يمكن أن ينبّهك هاتفك؟', 'तपाईंको फोन कहिले बज्न सक्छ?'],
  'During the day': ['白天', 'दिन के समय', 'Ban ngày', 'خلال النهار', 'दिउँसो'],
  'Evening and night notices wait for the morning.': ['晚上和夜间的通知等到早上再发。', 'शाम और रात की सूचनाएँ सुबह तक रुकती हैं।', 'Thông báo buổi tối và đêm sẽ chờ đến sáng.', 'إشعارات المساء والليل تنتظر حتى الصباح.', 'साँझ र रातका सूचना बिहानसम्म पर्खन्छन्।'],
  'Only on days I work': ['只在我上班的日子', 'सिर्फ़ जिस दिन मैं काम करूँ', 'Chỉ vào ngày tôi đi làm', 'فقط في أيام عملي', 'म काम गर्ने दिन मात्र'],
  'Anything else waits for your next shift.': ['其他通知等到你下次上班。', 'बाकी सब आपकी अगली शिफ्ट तक रुकता है।', 'Những thứ khác chờ đến ca sau của bạn.', 'أي شيء آخر ينتظر ورديتك التالية.', 'अरू सबै तपाईंको अर्को शिफ्टसम्म पर्खन्छ।'],
  'A change to a shift that starts within 12 hours, and anything your manager marks urgent, comes straight through. You can always open the app to look sooner.': ['12 小时内开始的班次变动，以及经理标为紧急的内容，会立即提醒。你也可以随时打开应用查看。', '12 घंटे के अंदर शुरू होने वाली शिफ्ट का बदलाव, और मैनेजर जिसे ज़रूरी बताए, तुरंत आता है। आप कभी भी ऐप खोलकर देख सकते हैं।', 'Thay đổi ca bắt đầu trong vòng 12 giờ và những gì quản lý đánh dấu khẩn sẽ báo ngay. Bạn luôn có thể mở ứng dụng để xem sớm hơn.', 'يصلك فورًا أي تغيير على وردية تبدأ خلال 12 ساعة وأي شيء يعلّمه مديرك كعاجل. يمكنك دائمًا فتح التطبيق للاطلاع قبل ذلك.', '12 घण्टाभित्र सुरु हुने शिफ्टको परिवर्तन, र म्यानेजरले अत्यावश्यक भनेको कुरा, तुरुन्तै आउँछ। तपाईं जहिले पनि एप खोलेर हेर्न सक्नुहुन्छ।'],
})

/** What the server writes in a notice (notices.ts, handbook.ts, shift-requests.ts, staff-docs.ts). `known` finds these; change them together. */
const NOTICES = block({
  'Your roster': ['你的排班', 'आपका रोस्टर', 'Lịch làm việc của bạn', 'جدولك', 'तपाईंको रोस्टर'],
  'Your hours were changed': ['你的工时已更改', 'आपके घंटे बदले गए', 'Giờ làm của bạn đã được sửa', 'تم تغيير ساعاتك', 'तपाईंको घण्टा बदलियो'],
  'Open shift': ['空缺班次', 'खाली शिफ्ट', 'Ca trống', 'وردية متاحة', 'खाली शिफ्ट'],
  'A colleague is asking you': ['同事在问你', 'एक साथी आपसे पूछ रहा है', 'Một đồng nghiệp đang hỏi bạn', 'زميل يسألك', 'एक सहकर्मीले तपाईंलाई सोध्दैछन्'],
  'Your shift request': ['你的班次申请', 'आपका शिफ्ट अनुरोध', 'Yêu cầu ca làm của bạn', 'طلب ورديتك', 'तपाईंको शिफ्ट अनुरोध'],
  'Your leave': ['你的休假', 'आपकी छुट्टी', 'Ngày phép của bạn', 'إجازتك', 'तपाईंको बिदा'],
  'A question about your hours': ['关于你工时的问题', 'आपके घंटों के बारे में सवाल', 'Câu hỏi về giờ làm của bạn', 'سؤال عن ساعاتك', 'तपाईंको घण्टाबारे प्रश्न'],
  'Certificate': ['证书', 'प्रमाणपत्र', 'Chứng chỉ', 'شهادة', 'प्रमाणपत्र'],
  'New message': ['新消息', 'नया संदेश', 'Tin nhắn mới', 'رسالة جديدة', 'नयाँ सन्देश'],
  'Your details': ['你的资料', 'आपकी जानकारी', 'Thông tin của bạn', 'بياناتك', 'तपाईंको विवरण'],
  'From your manager': ['来自经理', 'आपके मैनेजर से', 'Từ quản lý của bạn', 'من مديرك', 'तपाईंको म्यानेजरबाट'],
  'Your roster for the week of {day} is out. You have 1 shift: {list}.': ['{day} 这一周的排班已发布。你有 1 个班次：{list}。', '{day} वाले हफ़्ते का रोस्टर आ गया है। आपकी 1 शिफ्ट है: {list}।', 'Đã có lịch tuần của {day}. Bạn có 1 ca: {list}.', 'صدر جدول أسبوع {day}. لديك وردية واحدة: {list}.', '{day} को हप्ताको रोस्टर आयो। तपाईंको 1 शिफ्ट छ: {list}।'],
  'Your roster for the week of {day} is out. You have {n} shifts: {list}.': ['{day} 这一周的排班已发布。你有 {n} 个班次：{list}。', '{day} वाले हफ़्ते का रोस्टर आ गया है। आपकी {n} शिफ्ट हैं: {list}।', 'Đã có lịch tuần của {day}. Bạn có {n} ca: {list}.', 'صدر جدول أسبوع {day}. لديك {n} ورديات: {list}.', '{day} को हप्ताको रोस्टर आयो। तपाईंका {n} शिफ्ट छन्: {list}।'],
  'Your roster changed.': ['你的排班有变动。', 'आपका रोस्टर बदल गया है।', 'Lịch làm việc của bạn đã thay đổi.', 'تغيّر جدولك.', 'तपाईंको रोस्टर बदलियो।'],
  '{day} moved from {was} to {now}.': ['{day} 从 {was} 改为 {now}。', '{day} का समय {was} से बदलकर {now} हुआ।', '{day} chuyển từ {was} sang {now}.', '{day} نُقلت من {was} إلى {now}.', '{day} को समय {was} बाट {now} भयो।'],
  '{was} moved to {now}.': ['{was} 改为 {now}。', '{was} बदलकर {now} हुई।', '{was} chuyển sang {now}.', '{was} نُقلت إلى {now}.', '{was} बाट {now} मा सर्‍यो।'],
  'Added: {list}.': ['新增：{list}。', 'जोड़ी गई: {list}।', 'Thêm: {list}.', 'أُضيفت: {list}.', 'थपियो: {list}।'],
  'You are no longer on: {list}.': ['已取消的班次：{list}。', 'अब आपकी शिफ्ट नहीं है: {list}।', 'Bạn không còn làm ca: {list}.', 'لم تعد في وردية: {list}.', 'अब तपाईंको शिफ्ट छैन: {list}।'],
  '{n} shifts you could take are open in the week of {date}. Tap to see them and ask.': ['{date} 这一周有 {n} 个你可以上的空缺班次。点击查看并申请。', '{date} वाले हफ़्ते में {n} खाली शिफ्ट हैं जो आप ले सकते हैं। देखने और माँगने के लिए दबाएँ।', 'Tuần của {date} có {n} ca trống bạn có thể nhận. Chạm để xem và xin nhận.', 'توجد {n} ورديات متاحة يمكنك أخذها في أسبوع {date}. اضغط لرؤيتها وطلبها.', '{date} को हप्तामा तपाईंले लिन सक्ने {n} खाली शिफ्ट छन्। हेर्न र माग्न थिच्नुहोस्।'],
  'A shift is open: {shift}. Tap to ask for it.': ['有一个空缺班次：{shift}。点击申请。', 'एक शिफ्ट खाली है: {shift}। माँगने के लिए दबाएँ।', 'Có một ca trống: {shift}. Chạm để xin nhận.', 'توجد وردية متاحة: {shift}. اضغط لطلبها.', 'एउटा शिफ्ट खाली छ: {shift}। माग्न थिच्नुहोस्।'],
  '{name} wants to swap: their {theirs} for your {yours}.': ['{name} 想换班：用 {theirs} 换你的 {yours}。', '{name} अदला-बदली चाहते हैं: उनकी {theirs} के बदले आपकी {yours}।', '{name} muốn đổi ca: {theirs} của họ lấy {yours} của bạn.', '{name} يريد التبديل: ورديته {theirs} مقابل ورديتك {yours}.', '{name} साट्न चाहनुहुन्छ: उहाँको {theirs} को सट्टा तपाईंको {yours}।'],
  '{name} is asking you to take their shift {shift}.': ['{name} 请你代班：{shift}。', '{name} चाहते हैं कि आप उनकी शिफ्ट {shift} ले लें।', '{name} nhờ bạn nhận ca {shift} của họ.', '{name} يطلب منك أخذ ورديته {shift}.', '{name} ले आफ्नो शिफ्ट {shift} लिइदिन तपाईंलाई भन्दै हुनुहुन्छ।'],
  "{name} can't do {shift} and is offering it. Tap if you can take it.": ['{name} 不能上 {shift}，想让给别人。如果你可以，请点击。', '{name} {shift} नहीं कर सकते और इसे दे रहे हैं। अगर आप ले सकते हैं तो दबाएँ।', '{name} không làm được {shift} và đang nhường ca. Chạm nếu bạn nhận được.', '{name} لا يستطيع العمل في {shift} ويعرضها. اضغط إن كنت تستطيع أخذها.', '{name} ले {shift} गर्न सक्नुहुन्न र दिँदै हुनुहुन्छ। लिन सक्नुहुन्छ भने थिच्नुहोस्।'],
  'Approved: {what}.': ['已批准：{what}。', 'मंज़ूर: {what}।', 'Đã duyệt: {what}.', 'تمت الموافقة: {what}.', 'स्वीकृत: {what}।'],
  'Not approved: {what}.': ['未批准：{what}。', 'मंज़ूर नहीं: {what}।', 'Không được duyệt: {what}.', 'لم تتم الموافقة: {what}.', 'स्वीकृत भएन: {what}।'],
  'The roster stays as it was.': ['排班保持不变。', 'रोस्टर वैसा ही रहेगा।', 'Lịch giữ nguyên như cũ.', 'يبقى الجدول كما كان.', 'रोस्टर पहिलेजस्तै रहन्छ।'],
  'You asked for the open shift {shift}': ['你申请了空缺班次 {shift}', 'आपने खाली शिफ्ट {shift} माँगी', 'Bạn xin nhận ca trống {shift}', 'طلبت الوردية المتاحة {shift}', 'तपाईंले खाली शिफ्ट {shift} माग्नुभयो'],
  '{a} ({theirs}) and {b} ({yours}) want to swap': ['{a}（{theirs}）和 {b}（{yours}）想换班', '{a} ({theirs}) और {b} ({yours}) अदला-बदली चाहते हैं', '{a} ({theirs}) và {b} ({yours}) muốn đổi ca', '{a} ({theirs}) و{b} ({yours}) يريدان التبديل', '{a} ({theirs}) र {b} ({yours}) साट्न चाहनुहुन्छ'],
  "{a} will take {b}'s shift {shift}": ['{a} 将代 {b} 上 {shift}', '{a}, {b} की शिफ्ट {shift} लेंगे', '{a} sẽ nhận ca {shift} của {b}', '{a} سيأخذ وردية {b} في {shift}', '{a} ले {b} को शिफ्ट {shift} लिनुहुन्छ'],
  'You are offering {shift}': ['你让出了 {shift}', 'आप {shift} दे रहे हैं', 'Bạn đang nhường ca {shift}', 'أنت تعرض {shift}', 'तपाईं {shift} दिँदै हुनुहुन्छ'],
  'The open shift {shift} went to someone else. Thanks for asking.': ['空缺班次 {shift} 已给了别人。谢谢你的申请。', 'खाली शिफ्ट {shift} किसी और को मिल गई। पूछने के लिए धन्यवाद।', 'Ca trống {shift} đã có người khác nhận. Cảm ơn bạn đã xin.', 'ذهبت الوردية المتاحة {shift} إلى شخص آخر. شكرًا لطلبك.', 'खाली शिफ्ट {shift} अरू कसैलाई गयो। सोध्नुभएकोमा धन्यवाद।'],
  "{name} can't take {shift}. It is still yours.": ['{name} 不能代 {shift}。这个班次仍由你上。', '{name} {shift} नहीं ले सकते। यह अब भी आपकी है।', '{name} không nhận được {shift}. Ca này vẫn là của bạn.', '{name} لا يستطيع أخذ {shift}. ما زالت لك.', '{name} ले {shift} लिन सक्नुहुन्न। यो अझै तपाईंकै हो।'],
  'Your {what} for {dates} was approved.': ['你 {dates} 的{what}已批准。', '{dates} के लिए आपकी {what} मंज़ूर हो गई।', 'Đã duyệt {what} của bạn cho {dates}.', 'تمت الموافقة على {what} لتاريخ {dates}.', '{dates} को तपाईंको {what} स्वीकृत भयो।'],
  'Your {what} for {dates} was not approved. Your roster stays as it is.': ['你 {dates} 的{what}未获批准。排班保持不变。', '{dates} के लिए आपकी {what} मंज़ूर नहीं हुई। आपका रोस्टर वैसा ही रहेगा।', '{what} của bạn cho {dates} không được duyệt. Lịch của bạn giữ nguyên.', 'لم تتم الموافقة على {what} لتاريخ {dates}. يبقى جدولك كما هو.', '{dates} को तपाईंको {what} स्वीकृत भएन। तपाईंको रोस्टर जस्ताको तस्तै रहन्छ।'],
  'annual leave': ['年假', 'वार्षिक छुट्टी', 'phép năm', 'الإجازة السنوية', 'वार्षिक बिदा'],
  "sick or carer's leave": ['病假或照顾家人假', 'बीमारी या देखभाल की छुट्टी', 'nghỉ ốm hoặc chăm người thân', 'إجازة مرضية أو رعاية', 'बिरामी वा हेरचाह बिदा'],
  'personal leave': ['个人假', 'निजी छुट्टी', 'nghỉ việc riêng', 'إجازة شخصية', 'व्यक्तिगत बिदा'],
  'parental leave': ['育儿假', 'माता-पिता की छुट्टी', 'nghỉ chăm con', 'إجازة والدية', 'अभिभावक बिदा'],
  'long service leave': ['长期服务假', 'लंबी सेवा की छुट्टी', 'phép thâm niên', 'إجازة الخدمة الطويلة', 'लामो सेवा बिदा'],
  'unpaid leave': ['无薪假', 'बिना वेतन छुट्टी', 'nghỉ không lương', 'إجازة بدون أجر', 'बेतलबी बिदा'],
  'compassionate leave': ['慰唁假', 'शोक या आपात छुट्टी', 'nghỉ tang hoặc khẩn cấp gia đình', 'إجازة ظروف عائلية', 'शोक वा आपत्कालीन बिदा'],
  'leave': ['休假', 'छुट्टी', 'ngày phép', 'الإجازة', 'बिदा'],
  'Your manager has a question about your hours on {day}: “{text}” Answer it under Hours.': ['经理对你 {day} 的工时有疑问：“{text}”请在“工时”里回答。', '{day} के आपके घंटों के बारे में मैनेजर का सवाल है: “{text}” इसका जवाब घंटे में दें।', 'Quản lý hỏi về giờ làm ngày {day} của bạn: “{text}” Hãy trả lời ở mục Giờ làm.', 'لدى مديرك سؤال عن ساعاتك يوم {day}: “{text}” أجب عنه في الساعات.', '{day} को तपाईंको घण्टाबारे म्यानेजरको प्रश्न छ: “{text}” घण्टा भित्र जवाफ दिनुहोस्।'],
  'Your manager changed your hours on {day}: {what}. They said: “{text}” Not right? Say so under Hours.': ['经理更改了你 {day} 的工时：{what}。说明：“{text}”不对吗？请在“工时”里提出。', 'मैनेजर ने {day} के आपके घंटे बदले: {what}। उन्होंने कहा: “{text}” सही नहीं है? घंटे में बताएँ।', 'Quản lý đã sửa giờ làm ngày {day} của bạn: {what}. Họ ghi: “{text}” Không đúng? Hãy báo ở mục Giờ làm.', 'غيّر مديرك ساعاتك يوم {day}: {what}. وقال: “{text}” غير صحيح؟ أخبرنا في الساعات.', 'म्यानेजरले {day} को तपाईंको घण्टा बदल्नुभयो: {what}। उहाँले भन्नुभयो: “{text}” मिलेन? घण्टा भित्र भन्नुहोस्।'],
  'Your manager changed your hours on {day}: {what}. Not right? Say so under Hours.': ['经理更改了你 {day} 的工时：{what}。不对吗？请在“工时”里提出。', 'मैनेजर ने {day} के आपके घंटे बदले: {what}। सही नहीं है? घंटे में बताएँ।', 'Quản lý đã sửa giờ làm ngày {day} của bạn: {what}. Không đúng? Hãy báo ở mục Giờ làm.', 'غيّر مديرك ساعاتك يوم {day}: {what}. غير صحيح؟ أخبرنا في الساعات.', 'म्यानेजरले {day} को तपाईंको घण्टा बदल्नुभयो: {what}। मिलेन? घण्टा भित्र भन्नुहोस्।'],
  'start {was} to {now}': ['开始 {was} 改为 {now}', 'शुरू {was} से {now}', 'bắt đầu {was} thành {now}', 'البداية من {was} إلى {now}', 'सुरु {was} बाट {now}'],
  'finish {was} to {now}': ['结束 {was} 改为 {now}', 'समाप्त {was} से {now}', 'kết thúc {was} thành {now}', 'النهاية من {was} إلى {now}', 'अन्त्य {was} बाट {now}'],
  'break {was} to {now} minutes': ['休息 {was} 改为 {now} 分钟', 'ब्रेक {was} से {now} मिनट', 'nghỉ {was} thành {now} phút', 'الاستراحة من {was} إلى {now} دقيقة', 'ब्रेक {was} बाट {now} मिनेट'],
  'Your {what}: {state}. Add the new one under Certificates.': ['你的{what}：{state}。请在“证书”里添加新的。', 'आपका {what}: {state}। नया वाला प्रमाणपत्र में जोड़ें।', '{what} của bạn: {state}. Hãy thêm bản mới ở mục Chứng chỉ.', '{what}: {state}. أضف الجديدة في الشهادات.', 'तपाईंको {what}: {state}। नयाँ चाहिँ प्रमाणपत्र भित्र थप्नुहोस्।'],
  'expired yesterday': ['昨天已过期', 'कल ख़त्म हो गया', 'đã hết hạn hôm qua', 'انتهت أمس', 'हिजो म्याद सकियो'],
  'expired {n} days ago': ['已过期 {n} 天', '{n} दिन पहले ख़त्म हो गया', 'đã hết hạn {n} ngày trước', 'انتهت قبل {n} أيام', '{n} दिन अघि म्याद सकियो'],
  'expires today': ['今天到期', 'आज ख़त्म होता है', 'hết hạn hôm nay', 'تنتهي اليوم', 'आज म्याद सकिन्छ'],
  'expires tomorrow': ['明天到期', 'कल ख़त्म होगा', 'hết hạn ngày mai', 'تنتهي غدًا', 'भोलि म्याद सकिन्छ'],
  'expires in {n} days': ['{n} 天后到期', '{n} दिन में ख़त्म होगा', 'hết hạn sau {n} ngày', 'تنتهي خلال {n} أيام', '{n} दिनमा म्याद सकिन्छ'],
  'Your manager asked for this: {what}. Add it under Certificates.': ['经理需要你提供：{what}。请在“证书”里添加。', 'मैनेजर ने यह माँगा है: {what}। इसे प्रमाणपत्र में जोड़ें।', 'Quản lý cần bạn nộp: {what}. Hãy thêm ở mục Chứng chỉ.', 'طلب مديرك هذا: {what}. أضفه في الشهادات.', 'म्यानेजरले यो माग्नुभयो: {what}। प्रमाणपत्र भित्र थप्नुहोस्।'],
  'You asked to change the bank account your pay goes to. It changes when your manager confirms it. If this was not you, tell your manager in person now.': ['你申请了更改收工资的银行账户。经理确认后才会更改。如果不是你本人申请，请立即当面告诉经理。', 'आपने वेतन वाला बैंक खाता बदलने को कहा है। मैनेजर की पुष्टि पर यह बदलेगा। अगर यह आपने नहीं किया, तो अभी मैनेजर को मिलकर बताएँ।', 'Bạn đã xin đổi tài khoản ngân hàng nhận lương. Tài khoản sẽ đổi khi quản lý xác nhận. Nếu không phải bạn, hãy báo trực tiếp cho quản lý ngay.', 'طلبت تغيير الحساب البنكي الذي يصل إليه راتبك. يتغير عندما يؤكده مديرك. إن لم تكن أنت من طلب ذلك، فأخبر مديرك شخصيًا الآن.', 'तपाईंले तलब जाने बैंक खाता बदल्न माग्नुभयो। म्यानेजरले पुष्टि गरेपछि बदलिन्छ। यो तपाईंले गर्नुभएको होइन भने अहिले नै म्यानेजरलाई भेटेर भन्नुहोस्।'],
  'Your new bank account is confirmed and will be used from the next pay.': ['你的新银行账户已确认，从下次发薪开始使用。', 'आपका नया बैंक खाता पक्का हो गया है और अगले वेतन से इस्तेमाल होगा।', 'Tài khoản ngân hàng mới của bạn đã được xác nhận và sẽ dùng từ kỳ lương sau.', 'تم تأكيد حسابك البنكي الجديد وسيُستخدم ابتداءً من الراتب القادم.', 'तपाईंको नयाँ बैंक खाता पुष्टि भयो र अर्को तलबदेखि प्रयोग हुन्छ।'],
  'Your new super fund is confirmed and will be used from the next pay.': ['你的新养老金基金已确认，从下次发薪开始使用。', 'आपका नया सुपर फंड पक्का हो गया है और अगले वेतन से इस्तेमाल होगा।', 'Quỹ super mới của bạn đã được xác nhận và sẽ dùng từ kỳ lương sau.', 'تم تأكيد صندوق التقاعد الجديد وسيُستخدم ابتداءً من الراتب القادم.', 'तपाईंको नयाँ सुपर कोष पुष्टि भयो र अर्को तलबदेखि प्रयोग हुन्छ।'],
  'Your manager did not confirm your new bank account. Nothing has changed. Talk to them.': ['经理没有确认你的新银行账户。没有任何更改。请与经理沟通。', 'मैनेजर ने आपके नए बैंक खाते की पुष्टि नहीं की। कुछ नहीं बदला है। उनसे बात करें।', 'Quản lý chưa xác nhận tài khoản ngân hàng mới của bạn. Không có gì thay đổi. Hãy trao đổi với họ.', 'لم يؤكد مديرك حسابك البنكي الجديد. لم يتغير شيء. تحدث معه.', 'म्यानेजरले तपाईंको नयाँ बैंक खाता पुष्टि गर्नुभएन। केही बदलिएको छैन। उहाँसँग कुरा गर्नुहोस्।'],
  'Your manager did not confirm your new super fund. Nothing has changed. Talk to them.': ['经理没有确认你的新养老金基金。没有任何更改。请与经理沟通。', 'मैनेजर ने आपके नए सुपर फंड की पुष्टि नहीं की। कुछ नहीं बदला है। उनसे बात करें।', 'Quản lý chưa xác nhận quỹ super mới của bạn. Không có gì thay đổi. Hãy trao đổi với họ.', 'لم يؤكد مديرك صندوق التقاعد الجديد. لم يتغير شيء. تحدث معه.', 'म्यानेजरले तपाईंको नयाँ सुपर कोष पुष्टि गर्नुभएन। केही बदलिएको छैन। उहाँसँग कुरा गर्नुहोस्।'],
})

/** Wallet, and what the server says about early pay (wallet.ts, early-pay.ts). The agreement a person signs is not here on purpose. */
const WALLET = block({
  'What you have earned, and when it is paid': ['你赚了多少，何时发放', 'आपने कितना कमाया, और कब मिलेगा', 'Bạn đã kiếm được bao nhiêu và khi nào được trả', 'ما كسبته ومتى يُدفع', 'तपाईंले कति कमाउनुभयो, र कहिले पाइन्छ'],
  'Your pay': ['你的工资', 'आपका वेतन', 'Lương của bạn', 'راتبك', 'तपाईंको तलब'],
  'Earned, not yet paid': ['已赚取，尚未发放', 'कमाया, अभी मिला नहीं', 'Đã kiếm, chưa được trả', 'مكتسب ولم يُدفع بعد', 'कमाएको, अझै नपाएको'],
  'Some of your hours have no pay rate on file. Ask your manager to add your rate.': ['你有些工时没有登记工资标准。请让经理添加。', 'आपके कुछ घंटों की वेतन दर दर्ज नहीं है। मैनेजर से दर जोड़ने को कहें।', 'Một số giờ làm chưa có mức lương. Hãy nhờ quản lý thêm vào.', 'بعض ساعاتك ليس لها معدل أجر مسجّل. اطلب من مديرك إضافته.', 'तपाईंका केही घण्टाको तलब दर राखिएको छैन। म्यानेजरलाई दर थप्न भन्नुहोस्।'],
  'After estimated tax.': ['已扣除预估税款。', 'अनुमानित टैक्स के बाद।', 'Sau thuế ước tính.', 'بعد الضريبة التقديرية.', 'अनुमानित करपछि।'],
  '{hours} worked since {day}, at your rate with weekend, evening and holiday rates.': ['自 {day} 起工作了 {hours}，按你的工资标准计算，含周末、晚间和节假日费率。', '{day} से {hours} काम किया, आपकी दर पर, सप्ताहांत, शाम और छुट्टी की दरों के साथ।', 'Đã làm {hours} từ {day}, theo mức lương của bạn, gồm mức cuối tuần, buổi tối và ngày lễ.', 'عملت {hours} منذ {day}، بحسب معدلك مع معدلات نهاية الأسبوع والمساء والعطل.', '{day} देखि {hours} काम, तपाईंको दरमा, सप्ताहान्त, साँझ र बिदाका दरसहित।'],
  'No finished hours since your last pay.': ['上次发薪后还没有完成的工时。', 'पिछले वेतन के बाद कोई पूरे हुए घंटे नहीं।', 'Chưa có giờ làm hoàn tất kể từ kỳ lương trước.', 'لا ساعات مكتملة منذ راتبك الأخير.', 'पछिल्लो तलबपछि पूरा भएको घण्टा छैन।'],
  'Before tax': ['税前', 'टैक्स से पहले', 'Trước thuế', 'قبل الضريبة', 'कर अघि'],
  'Estimated tax': ['预估税款', 'अनुमानित टैक्स', 'Thuế ước tính', 'الضريبة التقديرية', 'अनुमानित कर'],
  'Early pay you already have': ['你已预支的工资', 'पहले ले चुके वेतन', 'Lương ứng bạn đã nhận', 'أجر مبكر حصلت عليه', 'तपाईंले पहिले लिइसकेको तलब'],
  'Next pay day': ['下次发薪日', 'अगला वेतन दिन', 'Ngày trả lương tới', 'يوم الدفع القادم', 'अर्को तलब दिन'],
  'Not set by your workplace': ['工作单位尚未设置', 'आपके कार्यस्थल ने तय नहीं किया', 'Nơi làm chưa đặt', 'لم يحدده مكان عملك', 'तपाईंको कार्यस्थलले तोकेको छैन'],
  'Next pay, from hours so far': ['下次工资（按目前工时）', 'अगला वेतन, अब तक के घंटों से', 'Lương kỳ tới, theo giờ đến nay', 'الراتب القادم من الساعات حتى الآن', 'अर्को तलब, अहिलेसम्मको घण्टाबाट'],
  'Your payslip is the final figure. Your workplace holds this money until pay day. Aria never holds it.': ['最终金额以工资单为准。发薪日前这笔钱由你的工作单位保管。Aria 从不保管。', 'पे स्लिप की रक़म ही अंतिम है। वेतन के दिन तक यह पैसा आपके कार्यस्थल के पास रहता है। Aria इसे कभी नहीं रखता।', 'Số cuối cùng là trên phiếu lương. Nơi làm giữ số tiền này đến ngày trả lương. Aria không bao giờ giữ.', 'الرقم النهائي هو ما في قسيمة راتبك. يحتفظ مكان عملك بهذا المال حتى يوم الدفع. Aria لا تحتفظ به أبدًا.', 'अन्तिम रकम तलब पर्चीको हो। तलब दिनसम्म यो पैसा तपाईंको कार्यस्थलसँग रहन्छ। Aria ले कहिल्यै राख्दैन।'],
  'Early pay': ['提前领工资', 'जल्दी वेतन', 'Ứng lương', 'الأجر المبكر', 'अग्रिम तलब'],
  'Your workplace has not switched on early pay, so you are paid on pay day as usual.': ['你的工作单位没有开通提前领工资，工资照常在发薪日发放。', 'आपके कार्यस्थल ने जल्दी वेतन चालू नहीं किया है, इसलिए आपको हमेशा की तरह वेतन के दिन पैसा मिलता है।', 'Nơi làm chưa bật ứng lương nên bạn được trả vào ngày lương như thường lệ.', 'لم يفعّل مكان عملك الأجر المبكر، لذا يُدفع لك في يوم الدفع كالمعتاد.', 'तपाईंको कार्यस्थलले अग्रिम तलब खोलेको छैन, त्यसैले सधैँजस्तै तलब दिनमा पाउनुहुन्छ।'],
  'You can ask for up to': ['你最多可以申请', 'आप इतना तक माँग सकते हैं', 'Bạn có thể xin tối đa', 'يمكنك طلب ما يصل إلى', 'तपाईं यति सम्म माग्न सक्नुहुन्छ'],
  'There is no fee and no interest. It is your own pay, early.': ['没有手续费，也没有利息。这是你自己的工资，只是提前领取。', 'कोई शुल्क नहीं, कोई ब्याज नहीं। यह आपका अपना वेतन है, बस पहले।', 'Không phí, không lãi. Đây là lương của chính bạn, nhận sớm.', 'لا رسوم ولا فوائد. إنه أجرك أنت، مبكرًا.', 'कुनै शुल्क छैन, ब्याज छैन। यो तपाईंकै तलब हो, अलि छिटो।'],
  'Your workplace pays it from its own bank, and it comes off your next pay.': ['由你的工作单位从自己的银行账户支付，并从下次工资中扣除。', 'आपका कार्यस्थल इसे अपने बैंक से देता है, और यह अगले वेतन से कटता है।', 'Nơi làm trả từ ngân hàng của họ và trừ vào kỳ lương tới của bạn.', 'يدفعه مكان عملك من بنكه، ويُخصم من راتبك القادم.', 'तपाईंको कार्यस्थलले आफ्नै बैंकबाट दिन्छ, र अर्को तलबबाट काटिन्छ।'],
  'Ask for early pay': ['申请提前领工资', 'जल्दी वेतन माँगें', 'Xin ứng lương', 'اطلب أجرًا مبكرًا', 'अग्रिम तलब माग्नुहोस्'],
  'You took back your agreement, and {amount} of early pay has not come off a pay. Talk to your manager about it before asking for more.': ['你已撤回同意，还有 {amount} 预支工资未从工资中扣除。再次申请前请与经理沟通。', 'आपने अपनी सहमति वापस ली है, और {amount} जल्दी वेतन अभी किसी वेतन से नहीं कटा। और माँगने से पहले मैनेजर से बात करें।', 'Bạn đã rút lại đồng ý, và {amount} lương ứng chưa được trừ vào lương. Hãy trao đổi với quản lý trước khi xin thêm.', 'سحبت موافقتك، وما زال {amount} من الأجر المبكر لم يُخصم من راتب. تحدث مع مديرك قبل طلب المزيد.', 'तपाईंले सहमति फिर्ता लिनुभयो, र {amount} अग्रिम तलब अझै तलबबाट काटिएको छैन। थप माग्नुअघि म्यानेजरसँग कुरा गर्नुहोस्।'],
  'The amount you could take is under $1.': ['你可领取的金额不足 $1。', 'आप जो रक़म ले सकते हैं वह $1 से कम है।', 'Số tiền bạn có thể nhận dưới $1.', 'المبلغ الذي يمكنك أخذه أقل من $1.', 'तपाईंले लिन सक्ने रकम $1 भन्दा कम छ।'],
  'You agreed that early pay comes off your next pay. You can take that back at any time.': ['你同意预支工资从下次工资中扣除。你可以随时撤回。', 'आपने सहमति दी थी कि जल्दी वेतन अगले वेतन से कटेगा। आप इसे कभी भी वापस ले सकते हैं।', 'Bạn đã đồng ý trừ lương ứng vào kỳ lương tới. Bạn có thể rút lại bất cứ lúc nào.', 'وافقت على خصم الأجر المبكر من راتبك القادم. يمكنك سحب ذلك في أي وقت.', 'अग्रिम तलब अर्को तलबबाट काटिन्छ भन्नेमा तपाईं सहमत हुनुभयो। यो जहिले पनि फिर्ता लिन सक्नुहुन्छ।'],
  'Take back my agreement': ['撤回我的同意', 'मेरी सहमति वापस लें', 'Rút lại đồng ý của tôi', 'سحب موافقتي', 'मेरो सहमति फिर्ता लिनुहोस्'],
  'You took back your last agreement on {day}. Nothing comes off your pay under it.': ['你于 {day} 撤回了上次的同意。不会据此从你的工资中扣款。', 'आपने {day} को अपनी पिछली सहमति वापस ली। उसके तहत आपके वेतन से कुछ नहीं कटता।', 'Bạn đã rút lại đồng ý gần nhất vào {day}. Không khoản nào bị trừ lương theo đó.', 'سحبت موافقتك الأخيرة في {day}. لا يُخصم شيء من راتبك بموجبها.', 'तपाईंले {day} मा पछिल्लो सहमति फिर्ता लिनुभयो। त्यसअनुसार तलबबाट केही काटिँदैन।'],
  '{amount}, asked {day}': ['{amount}，{day} 申请', '{amount}, {day} को माँगा', '{amount}, xin ngày {day}', '{amount}، طُلب في {day}', '{amount}, {day} मा मागेको'],
  'Waiting for your manager': ['等待经理处理', 'मैनेजर के जवाब का इंतज़ार', 'Đang chờ quản lý', 'بانتظار مديرك', 'म्यानेजरको पर्खाइमा'],
  'Approved. Your workplace has not paid it yet': ['已批准。工作单位尚未支付', 'मंज़ूर। कार्यस्थल ने अभी पैसा नहीं दिया', 'Đã duyệt. Nơi làm chưa trả', 'تمت الموافقة. لم يدفعه مكان عملك بعد', 'स्वीकृत। कार्यस्थलले अझै दिएको छैन'],
  'Not approved. Nothing was paid or taken': ['未批准。没有支付也没有扣款', 'मंज़ूर नहीं। न कुछ दिया गया, न काटा गया', 'Không duyệt. Không trả và không trừ gì', 'لم تتم الموافقة. لم يُدفع ولم يُخصم شيء', 'स्वीकृत भएन। न दिइयो, न काटियो'],
  'Cancelled. Nothing was paid or taken': ['已取消。没有支付也没有扣款', 'रद्द। न कुछ दिया गया, न काटा गया', 'Đã hủy. Không trả và không trừ gì', 'أُلغي. لم يُدفع ولم يُخصم شيء', 'रद्द भयो। न दिइयो, न काटियो'],
  'Paid to you, and all of it has come off your pay': ['已支付给你，并已全部从工资中扣除', 'आपको मिल गया, और पूरा वेतन से कट चुका है', 'Đã trả cho bạn và đã trừ hết vào lương', 'دُفع لك، وخُصم كله من راتبك', 'तपाईंलाई दिइयो, र सबै तलबबाट काटिसकियो'],
  'Paid to you. {taken} has come off your pay, {left} still to come off': ['已支付给你。已从工资中扣除 {taken}，还剩 {left} 待扣', 'आपको मिल गया। {taken} वेतन से कट चुका है, {left} अभी कटना है', 'Đã trả cho bạn. Đã trừ {taken}, còn {left} chưa trừ', 'دُفع لك. خُصم {taken} من راتبك، وبقي {left}', 'तपाईंलाई दिइयो। {taken} तलबबाट काटियो, {left} काट्न बाँकी'],
  'Paid to you. {left} still to come off': ['已支付给你。还有 {left} 待扣', 'आपको मिल गया। {left} अभी कटना है', 'Đã trả cho bạn. Còn {left} chưa trừ', 'دُفع لك. بقي {left} للخصم', 'तपाईंलाई दिइयो। {left} काट्न बाँकी'],
  'Paid to you. {taken} has come off your pay, {left} does not come off your pay, because you took back your agreement': ['已支付给你。已扣除 {taken}，因你撤回同意，其余 {left} 不从工资中扣除', 'आपको मिल गया। {taken} वेतन से कट चुका है, {left} नहीं कटेगा, क्योंकि आपने सहमति वापस ले ली', 'Đã trả cho bạn. Đã trừ {taken}, còn {left} không trừ vào lương vì bạn đã rút lại đồng ý', 'دُفع لك. خُصم {taken} من راتبك، ولا يُخصم {left} لأنك سحبت موافقتك', 'तपाईंलाई दिइयो। {taken} काटियो, {left} काटिँदैन, किनकि तपाईंले सहमति फिर्ता लिनुभयो'],
  'Paid to you. {left} does not come off your pay, because you took back your agreement': ['已支付给你。因你撤回同意，{left} 不从工资中扣除', 'आपको मिल गया। {left} वेतन से नहीं कटेगा, क्योंकि आपने सहमति वापस ले ली', 'Đã trả cho bạn. {left} không trừ vào lương vì bạn đã rút lại đồng ý', 'دُفع لك. لا يُخصم {left} من راتبك لأنك سحبت موافقتك', 'तपाईंलाई दिइयो। {left} तलबबाट काटिँदैन, किनकि तपाईंले सहमति फिर्ता लिनुभयो'],
  'Early pay is not switched on at your workplace.': ['你的工作单位没有开通提前领工资。', 'आपके कार्यस्थल पर जल्दी वेतन चालू नहीं है।', 'Nơi làm của bạn chưa bật ứng lương.', 'الأجر المبكر غير مفعّل في مكان عملك.', 'तपाईंको कार्यस्थलमा अग्रिम तलब खुला छैन।'],
  'Early pay is for people currently on the team.': ['提前领工资仅限目前在职的员工。', 'जल्दी वेतन सिर्फ़ मौजूदा टीम के लोगों के लिए है।', 'Ứng lương dành cho người đang làm trong nhóm.', 'الأجر المبكر لمن هم حاليًا في الفريق.', 'अग्रिम तलब अहिले टोलीमा भएकाका लागि हो।'],
  'Your date of birth is not on file, so early pay cannot be offered yet. Ask your manager to add it.': ['没有登记你的出生日期，暂时不能提前领工资。请让经理添加。', 'आपकी जन्मतिथि दर्ज नहीं है, इसलिए अभी जल्दी वेतन नहीं दिया जा सकता। मैनेजर से जोड़ने को कहें।', 'Chưa có ngày sinh của bạn nên chưa thể ứng lương. Hãy nhờ quản lý thêm vào.', 'تاريخ ميلادك غير مسجّل، لذا لا يمكن تقديم الأجر المبكر بعد. اطلب من مديرك إضافته.', 'तपाईंको जन्ममिति राखिएको छैन, त्यसैले अहिले अग्रिम तलब दिन मिल्दैन। म्यानेजरलाई थप्न भन्नुहोस्।'],
  'You are under 18, so a parent or guardian has to agree in writing before any early pay. Ask your manager.': ['你未满 18 岁，提前领工资须先由父母或监护人书面同意。请询问经理。', 'आप 18 से कम के हैं, इसलिए जल्दी वेतन से पहले माता-पिता या अभिभावक की लिखित सहमति चाहिए। मैनेजर से पूछें।', 'Bạn dưới 18 tuổi nên cha mẹ hoặc người giám hộ phải đồng ý bằng văn bản trước khi ứng lương. Hãy hỏi quản lý.', 'عمرك أقل من 18 عامًا، لذا يجب أن يوافق أحد الوالدين أو الوصي كتابيًا قبل أي أجر مبكر. اسأل مديرك.', 'तपाईं 18 वर्षमुनि हुनुहुन्छ, त्यसैले अग्रिम तलबअघि अभिभावकको लिखित सहमति चाहिन्छ। म्यानेजरलाई सोध्नुहोस्।'],
  'Some of your hours have no pay rate on file, so what you have earned is unknown. Ask your manager to add your rate.': ['你有些工时没有登记工资标准，因此无法得知你赚了多少。请让经理添加。', 'आपके कुछ घंटों की वेतन दर दर्ज नहीं है, इसलिए कमाई पता नहीं है। मैनेजर से दर जोड़ने को कहें।', 'Một số giờ làm chưa có mức lương nên chưa rõ bạn đã kiếm bao nhiêu. Hãy nhờ quản lý thêm vào.', 'بعض ساعاتك ليس لها معدل أجر مسجّل، لذا ما كسبته غير معروف. اطلب من مديرك إضافته.', 'तपाईंका केही घण्टाको तलब दर छैन, त्यसैले कमाइ थाहा छैन। म्यानेजरलाई दर थप्न भन्नुहोस्।'],
  'Nothing earned yet since your last pay.': ['上次发薪后还没有收入。', 'पिछले वेतन के बाद अभी कुछ नहीं कमाया।', 'Chưa kiếm được gì kể từ kỳ lương trước.', 'لم تكسب شيئًا بعد منذ راتبك الأخير.', 'पछिल्लो तलबपछि अझै केही कमाइ छैन।'],
  'You have already taken what is available before pay day.': ['发薪日前可领取的金额你已领完。', 'वेतन के दिन से पहले जो मिल सकता था, आप ले चुके हैं।', 'Bạn đã nhận hết số có thể ứng trước ngày lương.', 'لقد أخذت كل المتاح قبل يوم الدفع.', 'तलब दिनअघि पाइने सबै तपाईंले लिइसक्नुभयो।'],
  'Type an amount of $1 or more.': ['请输入 $1 或以上的金额。', '$1 या उससे ज़्यादा रक़म लिखें।', 'Nhập số tiền từ $1 trở lên.', 'اكتب مبلغًا قدره $1 أو أكثر.', '$1 वा बढी रकम लेख्नुहोस्।'],
  'The most you can ask for now is {amount}.': ['你现在最多可以申请 {amount}。', 'अभी आप ज़्यादा से ज़्यादा {amount} माँग सकते हैं।', 'Hiện bạn có thể xin tối đa {amount}.', 'أقصى ما يمكنك طلبه الآن هو {amount}.', 'अहिले तपाईं बढीमा {amount} माग्न सक्नुहुन्छ।'],
  'The agreement could not be loaded. Please try again.': ['无法加载协议。请重试。', 'सहमति पत्र लोड नहीं हो सका। कृपया फिर कोशिश करें।', 'Không tải được bản thỏa thuận. Vui lòng thử lại.', 'تعذّر تحميل الاتفاقية. حاول مرة أخرى من فضلك.', 'सहमतिपत्र लोड हुन सकेन। कृपया फेरि प्रयास गर्नुहोस्।'],
  '{amount} approved. Your workplace pays it from its own bank.': ['{amount} 已批准。由你的工作单位从自己的银行账户支付。', '{amount} मंज़ूर। आपका कार्यस्थल इसे अपने बैंक से देता है।', 'Đã duyệt {amount}. Nơi làm trả từ ngân hàng của họ.', 'تمت الموافقة على {amount}. يدفعه مكان عملك من بنكه.', '{amount} स्वीकृत। कार्यस्थलले आफ्नै बैंकबाट दिन्छ।'],
  'Asked for {amount}. Your manager decides.': ['已申请 {amount}。由经理决定。', '{amount} माँगा। फ़ैसला मैनेजर करेंगे।', 'Đã xin {amount}. Quản lý sẽ quyết định.', 'طُلب {amount}. القرار لمديرك.', '{amount} मागियो। निर्णय म्यानेजरले गर्नुहुन्छ।'],
  'How much? Up to {amount}': ['多少？最多 {amount}', 'कितना? {amount} तक', 'Bao nhiêu? Tối đa {amount}', 'كم؟ حتى {amount}', 'कति? {amount} सम्म'],
  'All of it': ['全部', 'पूरा', 'Toàn bộ', 'كله', 'सबै'],
  'Read the agreement': ['阅读协议', 'सहमति पत्र पढ़ें', 'Đọc thỏa thuận', 'اقرأ الاتفاقية', 'सहमतिपत्र पढ्नुहोस्'],
  'Read this before you agree. A copy is kept with your request.': ['同意前请先阅读。副本会随申请一起保存。', 'सहमति देने से पहले इसे पढ़ें। इसकी एक प्रति आपके अनुरोध के साथ रखी जाती है।', 'Hãy đọc trước khi đồng ý. Một bản sao được lưu cùng yêu cầu của bạn.', 'اقرأ هذا قبل أن توافق. تُحفظ نسخة مع طلبك.', 'सहमत हुनुअघि यो पढ्नुहोस्। एक प्रति तपाईंको अनुरोधसँग राखिन्छ।'],
  'It is written in English. If any of it is not clear, ask somebody you trust before you sign.': ['协议是英文的。如有不清楚的地方，签署前请先问你信任的人。', 'यह अंग्रेज़ी में लिखा है। अगर कुछ साफ़ न हो, तो साइन करने से पहले किसी भरोसेमंद व्यक्ति से पूछें।', 'Bản này viết bằng tiếng Anh. Nếu có gì chưa rõ, hãy hỏi người bạn tin tưởng trước khi ký.', 'إنها مكتوبة بالإنجليزية. إن كان فيها ما هو غير واضح، فاسأل شخصًا تثق به قبل أن توقّع.', 'यो अंग्रेजीमा लेखिएको छ। केही स्पष्ट नभए, हस्ताक्षर गर्नुअघि विश्वासिलो मान्छेलाई सोध्नुहोस्।'],
  'Type your full name to agree': ['输入你的全名表示同意', 'सहमति के लिए अपना पूरा नाम लिखें', 'Nhập họ tên đầy đủ để đồng ý', 'اكتب اسمك الكامل للموافقة', 'सहमत हुन आफ्नो पूरा नाम लेख्नुहोस्'],
  'I agree. Ask for {amount}': ['我同意。申请 {amount}', 'मैं सहमत हूँ। {amount} माँगें', 'Tôi đồng ý. Xin {amount}', 'أوافق. اطلب {amount}', 'म सहमत छु। {amount} माग्नुहोस्'],
  'Change the amount': ['更改金额', 'रक़म बदलें', 'Đổi số tiền', 'تغيير المبلغ', 'रकम बदल्नुहोस्'],
  'Your agreement is taken back. Nothing more comes off your pay under it.': ['你的同意已撤回。不会再据此从工资中扣款。', 'आपकी सहमति वापस ले ली गई। उसके तहत अब वेतन से कुछ नहीं कटेगा।', 'Đã rút lại đồng ý của bạn. Không khoản nào nữa bị trừ lương theo đó.', 'سُحبت موافقتك. لن يُخصم شيء آخر من راتبك بموجبها.', 'तपाईंको सहमति फिर्ता भयो। त्यसअनुसार अब तलबबाट केही काटिँदैन।'],
  'From now, nothing more comes off your pay for early pay. Any request that has not been paid yet is cancelled.': ['从现在起，不再因提前领工资从你的工资中扣款。尚未支付的申请会取消。', 'अब से जल्दी वेतन के लिए आपके वेतन से कुछ नहीं कटेगा। जो अनुरोध अभी चुकाया नहीं गया, वह रद्द हो जाएगा।', 'Từ giờ sẽ không trừ thêm lương ứng vào lương của bạn. Yêu cầu chưa được trả sẽ bị hủy.', 'من الآن لن يُخصم شيء آخر من راتبك مقابل الأجر المبكر. يُلغى أي طلب لم يُدفع بعد.', 'अबदेखि अग्रिम तलबका लागि तलबबाट केही काटिँदैन। अझै नदिइएको अनुरोध रद्द हुन्छ।'],
  'You have {amount} that has not come off a pay yet. Talk to your manager about how that is settled.': ['你还有 {amount} 未从工资中扣除。请与经理商量如何结清。', '{amount} अभी किसी वेतन से नहीं कटा है। इसे कैसे निपटाना है, मैनेजर से बात करें।', 'Bạn còn {amount} chưa trừ vào lương. Hãy trao đổi với quản lý cách giải quyết.', 'لديك {amount} لم يُخصم من راتب بعد. تحدث مع مديرك عن كيفية تسويته.', '{amount} अझै तलबबाट काटिएको छैन। यो कसरी मिलाउने, म्यानेजरसँग कुरा गर्नुहोस्।'],
  'Take it back': ['撤回', 'वापस लें', 'Rút lại', 'سحب', 'फिर्ता लिनुहोस्'],
  'Tips': ['小费', 'टिप', 'Tiền tip', 'الإكراميات', 'टिप्स'],
  'Your share of tips shows here only when your workplace uses early pay in Aria.': ['只有当工作单位在 Aria 中使用提前领工资时，你的小费份额才会显示在这里。', 'टिप में आपका हिस्सा यहाँ तभी दिखता है जब आपका कार्यस्थल Aria में जल्दी वेतन इस्तेमाल करता है।', 'Phần tip của bạn chỉ hiện ở đây khi nơi làm dùng ứng lương trong Aria.', 'تظهر حصتك من الإكراميات هنا فقط عندما يستخدم مكان عملك الأجر المبكر في Aria.', 'तपाईंको कार्यस्थलले Aria मा अग्रिम तलब प्रयोग गर्दा मात्र टिप्सको भाग यहाँ देखिन्छ।'],
  'Tips are not part of early pay.': ['小费不包含在提前领工资中。', 'टिप जल्दी वेतन का हिस्सा नहीं है।', 'Tiền tip không thuộc phần ứng lương.', 'الإكراميات ليست جزءًا من الأجر المبكر.', 'टिप्स अग्रिम तलबको भाग होइन।'],
  'Tips could not be read from the till.': ['无法从收银机读取小费。', 'टिप की जानकारी टिल से नहीं मिल सकी।', 'Không đọc được tiền tip từ máy tính tiền.', 'تعذّرت قراءة الإكراميات من صندوق الدفع.', 'टिलबाट टिप्स पढ्न सकिएन।'],
  'The till has recorded no tips since the last pay.': ['上次发薪后收银机没有记录小费。', 'पिछले वेतन के बाद टिल में कोई टिप दर्ज नहीं हुई।', 'Máy tính tiền chưa ghi nhận tiền tip nào từ kỳ lương trước.', 'لم يسجّل صندوق الدفع أي إكراميات منذ الراتب الأخير.', 'पछिल्लो तलबपछि टिलमा कुनै टिप्स रेकर्ड छैन।'],
  'Pay slips and super': ['工资单和养老金', 'पे स्लिप और सुपर', 'Phiếu lương và super', 'قسائم الراتب والتقاعد', 'तलब पर्ची र सुपर'],
  'Your pay slips': ['你的工资单', 'आपकी पे स्लिप', 'Phiếu lương của bạn', 'قسائم راتبك', 'तपाईंका तलब पर्चीहरू'],
  'No pay slips yet. One appears when your workplace approves a pay run with you in it.': ['还没有工资单。工作单位批准包含你的发薪后会显示。', 'अभी कोई पे स्लिप नहीं। जब कार्यस्थल आपके वेतन को मंज़ूर करेगा तब दिखेगी।', 'Chưa có phiếu lương. Phiếu sẽ hiện khi nơi làm duyệt kỳ lương có bạn.', 'لا قسائم راتب بعد. تظهر واحدة عندما يعتمد مكان عملك دفعة رواتب تشملك.', 'अझै तलब पर्ची छैन। कार्यस्थलले तपाईं समावेश तलब स्वीकृत गरेपछि देखिन्छ।'],
  'Last pay slip, {from} to {to}': ['上一张工资单，{from} 至 {to}', 'पिछली पे स्लिप, {from} से {to}', 'Phiếu lương gần nhất, {from} đến {to}', 'آخر قسيمة راتب، من {from} إلى {to}', 'पछिल्लो तलब पर्ची, {from} देखि {to}'],
  'To your bank': ['转入你的银行账户', 'आपके बैंक में', 'Vào ngân hàng của bạn', 'إلى حسابك البنكي', 'तपाईंको बैंकमा'],
  'Super': ['养老金（super）', 'सुपर', 'Super (hưu trí)', 'التقاعد', 'सुपर'],
  'This is the super on your pay slip. Your fund can tell you when it arrived.': ['这是工资单上的养老金。基金公司可以告诉你何时到账。', 'यह आपकी पे स्लिप पर लिखा सुपर है। यह कब पहुँचा, आपका फंड बता सकता है।', 'Đây là khoản super trên phiếu lương. Quỹ của bạn có thể cho biết khi nào tiền đến.', 'هذا مبلغ التقاعد في قسيمة راتبك. يمكن لصندوقك إخبارك بموعد وصوله.', 'यो तपाईंको तलब पर्चीको सुपर हो। कहिले पुग्यो, तपाईंको कोषले भन्न सक्छ।'],
  'All my pay slips': ['我的全部工资单', 'मेरी सभी पे स्लिप', 'Tất cả phiếu lương', 'كل قسائم راتبي', 'मेरा सबै तलब पर्ची'],
  'Ask for leave': ['申请休假', 'छुट्टी माँगें', 'Xin nghỉ phép', 'اطلب إجازة', 'बिदा माग्नुहोस्'],
  '{n} days annual leave': ['年假 {n} 天', '{n} दिन वार्षिक छुट्टी', '{n} ngày phép năm', '{n} أيام إجازة سنوية', '{n} दिन वार्षिक बिदा'],
  '{n} days sick and carer’s leave': ['病假和照顾家人假 {n} 天', '{n} दिन बीमारी और देखभाल की छुट्टी', '{n} ngày nghỉ ốm và chăm người thân', '{n} أيام إجازة مرضية ورعاية', '{n} दिन बिरामी र हेरचाह बिदा'],
  '{n} days {kind}': ['{kind} {n} 天', '{n} दिन {kind}', '{n} ngày {kind}', '{n} أيام {kind}', '{n} दिन {kind}'],
  'counted from {day}': ['自 {day} 起计算', '{day} से गिना गया', 'tính từ {day}', 'محسوبة من {day}', '{day} देखि गनिएको'],
  'Casual shifts have no paid leave balance. You can still ask for days off.': ['临时工班次没有带薪假余额。你仍然可以申请休息日。', 'कैज़ुअल शिफ्ट में सवेतन छुट्टी नहीं होती। आप फिर भी छुट्टी माँग सकते हैं।', 'Ca làm thời vụ không có phép hưởng lương. Bạn vẫn có thể xin nghỉ.', 'الورديات العرضية ليس لها رصيد إجازة مدفوعة. ما زال بإمكانك طلب أيام راحة.', 'क्याजुअल शिफ्टमा तलबी बिदा हुँदैन। तैपनि तपाईं बिदा माग्न सक्नुहुन्छ।'],
  'Your manager has not added your leave balance yet.': ['经理还没有添加你的休假余额。', 'मैनेजर ने अभी आपकी छुट्टी का बैलेंस नहीं जोड़ा है।', 'Quản lý chưa thêm số ngày phép của bạn.', 'لم يضف مديرك رصيد إجازاتك بعد.', 'म्यानेजरले अझै तपाईंको बिदा मौज्दात थप्नुभएको छैन।'],
  'Saving for something?': ['在为什么存钱吗？', 'किसी चीज़ के लिए बचत कर रहे हैं?', 'Đang để dành cho điều gì?', 'هل تدّخر لشيء؟', 'केहीका लागि बचत गर्दै हुनुहुन्छ?'],
  'What you have earned is unknown, so there is nothing to compare yet.': ['你赚了多少尚不清楚，暂时无法比较。', 'आपकी कमाई पता नहीं है, इसलिए अभी तुलना नहीं हो सकती।', 'Chưa rõ bạn đã kiếm bao nhiêu nên chưa có gì để so sánh.', 'ما كسبته غير معروف، لذا لا شيء للمقارنة بعد.', 'तपाईंको कमाइ थाहा छैन, त्यसैले अहिले तुलना गर्न मिल्दैन।'],
  'What you have earned so far is enough to cover it.': ['你目前赚的钱足够了。', 'अब तक की कमाई इसके लिए काफ़ी है।', 'Số bạn đã kiếm đến nay đủ để chi trả.', 'ما كسبته حتى الآن يكفي لتغطيته.', 'अहिलेसम्मको कमाइले यो पुग्छ।'],
  'What you have earned so far is {n}% of it.': ['你目前赚的钱是所需的 {n}%。', 'अब तक की कमाई इसका {n}% है।', 'Số bạn đã kiếm đến nay bằng {n}% mức đó.', 'ما كسبته حتى الآن هو {n}% منه.', 'अहिलेसम्मको कमाइ यसको {n}% हो।'],
  'This is only a comparison. No money is set aside.': ['这只是比较。没有预留任何钱。', 'यह सिर्फ़ तुलना है। कोई पैसा अलग नहीं रखा जाता।', 'Đây chỉ là so sánh. Không có tiền nào được để riêng.', 'هذه مجرد مقارنة. لا يُحجز أي مال.', 'यो तुलना मात्र हो। कुनै पैसा छुट्याइएको छैन।'],
  'What for?': ['为了什么？', 'किसके लिए?', 'Để làm gì?', 'لأجل ماذا؟', 'केका लागि?'],
  'How much does it cost?': ['要多少钱？', 'इसकी क़ीमत कितनी है?', 'Giá bao nhiêu?', 'كم يكلّف؟', 'कति पर्छ?'],
  'Name it, and see how far the pay you have earned goes. It stays on this phone.': ['写下目标，看看你赚的钱能达到多少。只保存在这部手机上。', 'नाम लिखें, और देखें आपकी कमाई कहाँ तक पहुँचती है। यह इसी फ़ोन पर रहता है।', 'Đặt tên và xem số lương đã kiếm được đến đâu. Chỉ lưu trên điện thoại này.', 'سمِّه وشاهد إلى أي حد يصل ما كسبته. يبقى على هذا الهاتف.', 'नाम लेख्नुहोस्, र तपाईंको कमाइ कति पुग्छ हेर्नुहोस्। यो यही फोनमा रहन्छ।'],
  'Add a goal': ['添加目标', 'लक्ष्य जोड़ें', 'Thêm mục tiêu', 'أضف هدفًا', 'लक्ष्य थप्नुहोस्'],
})

/** More, and putting the app on the phone. */
const MORE = block({
  'My details': ['我的资料', 'मेरी जानकारी', 'Thông tin của tôi', 'بياناتي', 'मेरो विवरण'],
  'Phone, emergency contact, bank, super and tax': ['电话、紧急联系人、银行、养老金和税务', 'फ़ोन, आपातकालीन संपर्क, बैंक, सुपर और टैक्स', 'Điện thoại, liên hệ khẩn cấp, ngân hàng, super và thuế', 'الهاتف وجهة اتصال الطوارئ والبنك والتقاعد والضريبة', 'फोन, आपत्कालीन सम्पर्क, बैंक, सुपर र कर'],
  'Ask for time off, see what was approved': ['申请休假，查看批准情况', 'छुट्टी माँगें, देखें क्या मंज़ूर हुआ', 'Xin nghỉ, xem đơn nào đã duyệt', 'اطلب إجازة وشاهد ما تمت الموافقة عليه', 'बिदा माग्नुहोस्, के स्वीकृत भयो हेर्नुहोस्'],
  "When I can't work": ['我不能上班的时间', 'जब मैं काम नहीं कर सकता', 'Khi tôi không làm được', 'متى لا أستطيع العمل', 'म काम गर्न नसक्ने समय'],
  'So you are not rostered or offered those times': ['这样就不会在这些时间给你排班', 'ताकि उन समय पर आपको शिफ्ट न दी जाए', 'Để không bị xếp ca vào những lúc đó', 'حتى لا تُدرج في الجدول في تلك الأوقات', 'त्यो समयमा तपाईंलाई शिफ्ट नदिइयोस् भनेर'],
  'My pay slips': ['我的工资单', 'मेरी पे स्लिप', 'Phiếu lương của tôi', 'قسائم راتبي', 'मेरा तलब पर्चीहरू'],
  'Every pay run you were in': ['你参与的每次发薪', 'हर वेतन जिसमें आप शामिल थे', 'Mọi kỳ lương có bạn', 'كل دفعة رواتب شملتك', 'तपाईं समावेश भएको हरेक तलब'],
  'Ask about me': ['问问我的情况', 'मेरे बारे में पूछें', 'Hỏi về tôi', 'اسأل عن أموري', 'मेरोबारे सोध्नुहोस्'],
  'Shifts, pay, hours and leave, in your own words': ['用你自己的话问班次、工资、工时和休假', 'शिफ्ट, वेतन, घंटे और छुट्टी, अपने शब्दों में', 'Ca làm, lương, giờ và ngày phép, bằng lời của bạn', 'الورديات والراتب والساعات والإجازة، بكلماتك', 'शिफ्ट, तलब, घण्टा र बिदा, आफ्नै शब्दमा'],
  'My papers': ['我的文件', 'मेरे काग़ज़ात', 'Giấy tờ của tôi', 'أوراقي', 'मेरा कागजात'],
  'Paperwork to finish and what you have signed': ['待完成的文件和你已签署的文件', 'पूरे करने वाले काग़ज़ात और जो आपने साइन किए', 'Giấy tờ cần hoàn tất và những gì bạn đã ký', 'الأوراق المطلوب إنهاؤها وما وقّعته', 'पूरा गर्नुपर्ने कागज र तपाईंले हस्ताक्षर गरेका'],
  'How things are done here, what to read, and papers to bring': ['这里的工作方式、要读的内容和要带的文件', 'यहाँ काम कैसे होता है, क्या पढ़ना है, और कौन से काग़ज़ लाने हैं', 'Cách làm việc ở đây, những gì cần đọc và giấy tờ cần mang', 'كيف تسير الأمور هنا وما يجب قراءته والأوراق المطلوب إحضارها', 'यहाँ काम कसरी हुन्छ, के पढ्ने, र ल्याउनुपर्ने कागज'],
  'Recipes': ['食谱', 'रेसिपी', 'Công thức', 'الوصفات', 'परिकार विधि'],
  'How to make it, and what you are signed off on': ['制作方法，以及你已通过考核的项目', 'कैसे बनाना है, और किसमें आपको मंज़ूरी मिली है', 'Cách làm và những món bạn đã được duyệt', 'طريقة التحضير وما تم اعتمادك فيه', 'कसरी बनाउने, र तपाईं केमा पास हुनुभयो'],
  'Certificates': ['证书', 'प्रमाणपत्र', 'Chứng chỉ', 'الشهادات', 'प्रमाणपत्रहरू'],
  'RSA, food safety, first aid': ['RSA、食品安全、急救', 'RSA, खाद्य सुरक्षा, प्राथमिक उपचार', 'RSA, an toàn thực phẩm, sơ cứu', 'RSA وسلامة الغذاء والإسعافات الأولية', 'RSA, खाद्य सुरक्षा, प्राथमिक उपचार'],
  'Check-ins and goals': ['面谈和目标', 'चेक-इन और लक्ष्य', 'Trao đổi và mục tiêu', 'المتابعات والأهداف', 'भेटघाट र लक्ष्य'],
  'What your manager has shared with you': ['经理与你分享的内容', 'जो आपके मैनेजर ने आपसे साझा किया', 'Những gì quản lý đã chia sẻ với bạn', 'ما شاركه مديرك معك', 'म्यानेजरले तपाईंसँग साझा गरेको'],
  'Training': ['培训', 'ट्रेनिंग', 'Đào tạo', 'التدريب', 'तालिम'],
  'Courses and quizzes': ['课程和测验', 'कोर्स और क्विज़', 'Khóa học và bài kiểm tra', 'الدورات والاختبارات', 'पाठ्यक्रम र क्विज'],
  'Everyone, groups and one-to-one. It is in your inbox.': ['所有人、群组和一对一聊天，都在收件箱里。', 'सभी, ग्रुप और एक-से-एक। यह आपके इनबॉक्स में है।', 'Mọi người, nhóm và trò chuyện riêng. Nằm trong hộp thư của bạn.', 'الجميع والمجموعات والمحادثات الفردية. تجدها في الوارد.', 'सबै जना, समूह र एक-एक। यो तपाईंको इनबक्समा छ।'],
  'Manage': ['管理', 'प्रबंधन', 'Quản lý', 'الإدارة', 'व्यवस्थापन'],
  'What the owner has asked you to look after': ['老板请你负责的事', 'जो मालिक ने आपको सँभालने को कहा है', 'Những việc chủ quán nhờ bạn phụ trách', 'ما طلب منك المالك الاهتمام به', 'मालिकले तपाईंलाई हेर्न भनेका काम'],
  'Everything else': ['其他所有内容', 'बाकी सब', 'Mọi thứ khác', 'كل شيء آخر', 'बाँकी सबै'],
  'Nothing in these for you yet. They move up when there is.': ['这些里面暂时没有你的内容。有了就会移到上面。', 'इनमें अभी आपके लिए कुछ नहीं है। होने पर ये ऊपर आ जाएँगे।', 'Chưa có gì cho bạn ở đây. Khi có, chúng sẽ chuyển lên trên.', 'لا شيء لك هنا بعد. ستنتقل إلى الأعلى عندما يوجد شيء.', 'यीमा तपाईंका लागि अझै केही छैन। भएपछि माथि सर्छन्।'],
  'Which of these you use': ['哪些页面有内容', 'इनमें से आप क्या इस्तेमाल करते हैं', 'Những mục bạn đang dùng', 'ما تستخدمه من هذه', 'यीमध्ये तपाईं के प्रयोग गर्नुहुन्छ'],
  'All of them are shown for now.': ['目前全部显示。', 'अभी सभी दिखाए जा रहे हैं।', 'Hiện đang hiện tất cả.', 'تُعرض كلها الآن.', 'अहिले सबै देखाइएका छन्।'],
  'What the owner asked you to manage': ['老板请你管理的内容', 'मालिक ने आपको क्या सँभालने को कहा', 'Việc chủ quán giao bạn quản lý', 'ما طلب منك المالك إدارته', 'मालिकले तपाईंलाई दिएको व्यवस्थापन'],
  'Main pages change to this language. Messages stay as they were written: tap Translate on one to read it in yours.': ['主要页面会换成这种语言。消息保持原文：点“翻译”即可用你的语言阅读。', 'मुख्य पेज इस भाषा में बदल जाते हैं। संदेश वैसे ही रहते हैं जैसे लिखे गए: अपनी भाषा में पढ़ने के लिए अनुवाद दबाएँ।', 'Các trang chính sẽ đổi sang ngôn ngữ này. Tin nhắn giữ nguyên như đã viết: chạm Dịch để đọc bằng ngôn ngữ của bạn.', 'تتحول الصفحات الرئيسية إلى هذه اللغة. تبقى الرسائل كما كُتبت: اضغط ترجمة على أي منها لقراءتها بلغتك.', 'मुख्य पृष्ठहरू यो भाषामा बदलिन्छन्। सन्देश लेखिएजस्तै रहन्छन्: आफ्नो भाषामा पढ्न अनुवाद थिच्नुहोस्।'],
  'Tablet PIN': ['平板 PIN 码', 'टैबलेट पिन', 'Mã PIN máy tính bảng', 'رمز PIN للجهاز اللوحي', 'ट्याब्लेट पिन'],
  'If your work has a tablet for clocking in, this is the PIN you type on it. Setting a new one replaces the old one.': ['如果工作地点用平板打卡，这就是你输入的 PIN 码。设置新的会替换旧的。', 'अगर आपके काम पर क्लॉक इन के लिए टैबलेट है, तो यही पिन उसमें डालें। नया पिन पुराने की जगह ले लेता है।', 'Nếu nơi làm có máy tính bảng để chấm công, đây là mã PIN bạn nhập. Đặt mã mới sẽ thay mã cũ.', 'إذا كان في عملك جهاز لوحي لتسجيل الحضور، فهذا هو الرمز الذي تكتبه عليه. تعيين رمز جديد يلغي القديم.', 'तपाईंको काममा क्लक इन गर्ने ट्याब्लेट छ भने, त्यसमा यही पिन टाइप गर्नुहोस्। नयाँ राखेपछि पुरानो हट्छ।'],
  'New PIN, 4 to 6 digits': ['新 PIN 码，4 到 6 位数字', 'नया पिन, 4 से 6 अंक', 'Mã PIN mới, 4 đến 6 chữ số', 'رمز جديد من 4 إلى 6 أرقام', 'नयाँ पिन, 4 देखि 6 अंक'],
  'Saved. Use it on the tablet at work.': ['已保存。请在工作地点的平板上使用。', 'सेव हो गया। काम पर टैबलेट में इसका इस्तेमाल करें।', 'Đã lưu. Hãy dùng trên máy tính bảng ở chỗ làm.', 'تم الحفظ. استخدمه على الجهاز اللوحي في العمل.', 'सेभ भयो। काममा ट्याब्लेटमा प्रयोग गर्नुहोस्।'],
  'Put My shifts on your phone': ['把“我的班次”放到手机上', 'My shifts को अपने फ़ोन पर रखें', 'Đưa My shifts vào điện thoại', 'ضع My shifts على هاتفك', 'My shifts आफ्नो फोनमा राख्नुहोस्'],
  'It opens like any other app and still shows your shifts with no signal.': ['它像其他应用一样打开，没有信号也能看到班次。', 'यह किसी भी ऐप की तरह खुलता है और बिना सिग्नल भी आपकी शिफ्ट दिखाता है।', 'Mở như mọi ứng dụng khác và vẫn hiện ca làm khi mất sóng.', 'يفتح كأي تطبيق آخر ويعرض ورديّاتك حتى بدون إشارة.', 'यो अरू एपजस्तै खुल्छ र सिग्नल नहुँदा पनि तपाईंका शिफ्ट देखाउँछ।'],
  'Tap the Share button in Safari, then Add to Home Screen. It needs to be there for notices to reach your phone.': ['在 Safari 里点分享按钮，再点“添加到主屏幕”。这样手机才能收到通知。', 'Safari में शेयर बटन दबाएँ, फिर “होम स्क्रीन में जोड़ें” चुनें। सूचनाएँ फ़ोन तक पहुँचने के लिए यह ज़रूरी है।', 'Trong Safari, chạm nút Chia sẻ rồi chọn Thêm vào MH chính. Cần có ở đó thì thông báo mới đến điện thoại.', 'اضغط زر المشاركة في Safari ثم «إضافة إلى الشاشة الرئيسية». يجب أن يكون هناك لتصل الإشعارات إلى هاتفك.', 'Safari मा सेयर बटन थिच्नुहोस्, अनि “होम स्क्रिनमा थप्नुहोस्” छान्नुहोस्। सूचना फोनमा आउन यो चाहिन्छ।'],
  'If you do not see Add to Home Screen in the Share menu, open this page in Safari and look there.': ['如果分享菜单里没有“添加到主屏幕”，请在 Safari 里打开此页面再找。', 'अगर शेयर मेन्यू में “होम स्क्रीन में जोड़ें” न दिखे, तो यह पेज Safari में खोलकर देखें।', 'Nếu không thấy Thêm vào MH chính trong menu Chia sẻ, hãy mở trang này bằng Safari và tìm ở đó.', 'إن لم تجد «إضافة إلى الشاشة الرئيسية» في قائمة المشاركة، فافتح هذه الصفحة في Safari وابحث هناك.', 'सेयर मेनुमा “होम स्क्रिनमा थप्नुहोस्” देखिएन भने यो पृष्ठ Safari मा खोलेर हेर्नुहोस्।'],
  'Open your browser’s menu and choose Add to Home screen or Install app.': ['打开浏览器菜单，选择“添加到主屏幕”或“安装应用”。', 'ब्राउज़र का मेन्यू खोलें और “होम स्क्रीन में जोड़ें” या “ऐप इंस्टॉल करें” चुनें।', 'Mở menu trình duyệt và chọn Thêm vào màn hình chính hoặc Cài đặt ứng dụng.', 'افتح قائمة المتصفح واختر «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق».', 'ब्राउजरको मेनु खोलेर “होम स्क्रिनमा थप्नुहोस्” वा “एप इन्स्टल गर्नुहोस्” छान्नुहोस्।'],
  'Add it': ['添加', 'जोड़ें', 'Thêm', 'أضفه', 'थप्नुहोस्'],
  'Not now': ['暂时不要', 'अभी नहीं', 'Để sau', 'ليس الآن', 'अहिले होइन'],
})

const ALL = { ...SHARED, ...INBOX, ...NOTICES, ...WALLET, ...MORE }
export const BLOCKS: Record<string, Block> = { SHARED, INBOX, NOTICES, WALLET, MORE }
export type Phrase = keyof typeof ALL
const AT: Record<Exclude<Lang, 'en'>, 0 | 1 | 2 | 3 | 4> = { zh: 0, hi: 1, vi: 2, ar: 3, ne: 4 }
type Vars = Record<string, string | number>
const fill = (s: string, v?: Vars) => (v ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m)) : s)

export const say = (lang: Lang, en: Phrase, v?: Vars): string => fill(lang === 'en' ? en : (ALL as Block)[en]?.[AT[lang]] ?? en, v)

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Mon 4 Jan" inside a sentence, in the language. The weekday is not worked out again: only the names change. */
function dates(lang: Lang, s: string): string {
  const f = (o: Intl.DateTimeFormatOptions, d: Date) => d.toLocaleDateString(langOf(lang).locale, { ...o, timeZone: 'UTC' })
  return s.replace(/\b(Sun|Mon|Tue|Wed|Thu|Fri|Sat),? (\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (_, w: string, n: string, m: string) => `${f({ day: 'numeric', month: 'short' }, new Date(Date.UTC(2024, MONTHS.indexOf(m), Number(n))))} (${f({ weekday: 'short' }, new Date(Date.UTC(2023, 0, 1 + DAYS.indexOf(w))))})`)
}
let shapes: Array<{ en: Phrase; match: RegExp; names: string[]; plain: number }> | null = null
/** One of our sentences, as written by the server with its {names} filled in. null = it is not one of ours. */
function whole(lang: Lang, text: string): string | null {
  if (Object.prototype.hasOwnProperty.call(ALL, text)) return say(lang, text as Phrase)
  shapes ??= (Object.keys(ALL) as Phrase[]).filter(k => k.includes('{')).map(en => ({ en, names: [...en.matchAll(/\{(\w+)\}/g)].map(m => m[1]), plain: en.replace(/\{\w+\}/g, '').length, match: new RegExp('^' + en.split(/\{\w+\}/).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)') + '$') }))
    // At least a few words of its own, or "{a}, {b}" would swallow anything. The most particular first.
    .filter(x => x.plain >= 8).sort((a, b) => b.plain - a.plain)
  // What fills a gap can be ours too ("annual leave"), but a single word with a capital is somebody's name.
  const inside = (v: string) => (/^[A-Z][^\s]*$/.test(v) ? v : known(lang, v))
  for (const x of shapes) { const m = x.match.exec(text); if (m) return say(lang, x.en, Object.fromEntries(x.names.map((n, i) => [n, n === 'text' ? m[i + 1] : inside(m[i + 1])]))) }
  return null
}
/** A server's sentence, or several of them one after another, in the language where they are ours. Anything else is given back as it came. */
export function known(lang: Lang, text: string): string {
  if (lang === 'en' || !text) return text
  const parts = text.split(/(?<=[.?!”]) (?=[A-Z])/)
  if (parts.length > 1) { const each = parts.map(p => whole(lang, p)); if (each.every(p => p !== null)) return each.join(' ') }
  const one = whole(lang, text); if (one !== null) return one
  if (parts.length > 1) return parts.map(p => whole(lang, p) ?? dates(lang, p)).join(' ')
  const list = text.split(', '); if (list.length > 1) return list.map(p => whole(lang, p) ?? dates(lang, p)).join(lang === 'ar' ? '، ' : ', ')
  return dates(lang, text)
}
/** The venue's own clock: only the date is read. */
export const sayDay = (lang: Lang, naive: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(naive.slice(0, 10) + 'T12:00:00Z').toLocaleDateString(langOf(lang).locale, { ...o, timeZone: 'UTC' })
