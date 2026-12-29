/* Reuse supplied examples; keep their origin and actual inflected answers. */
(function(){
  var D=window.VOCAB_DATA,X=window.VOCAB_EXERCISES,examples={};
  D.entries.forEach(function(e){if(e.bookId==='junior-688'&&!e.extra&&X[e.id])examples[e.word]=X[e.id];});
  D.entries.forEach(function(e){if(!X[e.id]&&!X[e.word]&&examples[e.word])X[e.id]=examples[e.word];});
  var book=D.books.find(function(b){return b.id==='junior-688';});
  if(book)book.units.forEach(function(u){
    var main=D.entries.filter(function(e){return e.bookId===book.id&&e.unit===u.id&&!e.extra;});
    u.sourceStart=Math.min.apply(null,main.map(function(e){return e.sourceNumber;}));
    u.sourceEnd=Math.max.apply(null,main.map(function(e){return e.sourceNumber;}));
    u.title=main.length+' 个主词 · 含搭配与拓展';
  });
  // Authored, guided two-turn conversations. Other vocabulary uses an example-sharing dialogue.
  var rows=[
    ['ancient','参观古镇','What did you see on your trip?','I saw an ancient bridge.','我看见了一座古老的桥。','What did you like about it?','说说你喜欢这座古桥的哪个地方。'],
    ['camp','周末计划','What shall we do this weekend?','We can camp by the lake.','我们可以在湖边露营。','What should we take with us?','说出露营需要携带的东西。'],
    ['pack','出发准备','Are you ready for the trip?','Not yet. I need to pack my bag.','还没有。我需要收拾行李。','What will you put in your bag?','回答你会带哪些东西。'],
    ['vacation','假期安排','What will you do on vacation?','I will visit my grandparents on vacation.','我会在假期看望祖父母。','How will you get there?','回答你会怎样去。'],
    ['comfortable','选座位','How is your new chair?','It is very comfortable.','它很舒服。','Where do you use it?','说说你在哪里使用它。'],
    ['invite','邀请朋友','What will you do for your birthday?','I will invite my friends to my home.','我会邀请朋友来家里。','What will you do together?','说说你们会一起做什么。'],
    ['borrow','借书','Can I help you?','May I borrow this book?','我可以借这本书吗？','Of course. When will you return it?','告诉对方你何时还书。'],
    ['weather','谈论天气','What is the weather like today?','The weather is sunny and warm.','天气晴朗而温暖。','What would you like to do outside?','根据天气提出一个户外活动。'],
    ['hungry','吃饭','How are you feeling?','I am hungry. Can we have lunch now?','我饿了。我们现在能吃午饭吗？','Sure. What would you like to eat?','回答你想吃什么。'],
    ['help','请求帮助','You look worried. What is wrong?','I need help with my homework.','我的作业需要帮助。','Which question is difficult?','指出一个困难，并解释哪里不懂。'],
    ['library','安排见面','Where shall we meet after school?','Let us meet at the library.','我们在图书馆见面吧。','What time should we meet?','约定一个见面时间。'],
    ['busy','调整计划','Can you play with me this afternoon?','Sorry, I am busy with my homework.','对不起，我正忙着做作业。','How about tomorrow?','回应明天的邀请并说明理由。'],
    ['important','学习方法','Why do you read English every day?','It is important to practise every day.','每天练习很重要。','How long do you usually practise?','说说每天练多久、练什么。'],
    ['different','比较爱好','Do you and your friend have the same hobbies?','No, our hobbies are different.','不，我们的爱好不同。','What do you each enjoy?','分别介绍你们的爱好。'],
    ['write','分享近况','What are you doing?','I want to write a letter to my friend.','我想给朋友写封信。','What will you tell your friend?','说说你要分享的事情。'],
    ['value','选择礼物','Why do you keep this old photo?','It has great value to me.','它对我很有价值。','What memory does it bring back?','描述这张照片让你想起什么。']
  ];
  D.entries.forEach(function(e){var r=rows.find(function(r){return r[0]===e.word;});if(r)e.dialogue={title:r[1]+' · 两轮对话',turns:[{partner:r[2],model:r[3],translation:r[4],instruction:'用目标词回答对方，可以先听参考回答再换成自己的话。'},{partner:r[5],model:'',translation:'',instruction:r[6]}]};});
})();
