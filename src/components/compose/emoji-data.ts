// Emoji for the chat pickers, by category, each with a few words to search by.
// Written as "emoji words…" entries separated by "|" to keep the list compact.

export type EmojiCategory =
  "smileys" | "people" | "animals" | "food" | "activities" | "travel" | "objects" | "symbols";

export const EMOJI_CATEGORY_LABELS: Record<EmojiCategory, string> = {
  smileys: "Smileys",
  people: "People",
  animals: "Animals & nature",
  food: "Food & drink",
  activities: "Activities",
  travel: "Travel & places",
  objects: "Objects",
  symbols: "Symbols",
};

// The icon shown on each category tab.
export const EMOJI_CATEGORY_ICONS: Record<EmojiCategory, string> = {
  smileys: "😀",
  people: "👋",
  animals: "🐶",
  food: "🍕",
  activities: "⚽",
  travel: "✈️",
  objects: "💡",
  symbols: "❤️",
};

const RAW: Record<EmojiCategory, string> = {
  smileys:
    "😀 grin smile happy|😃 smile happy joy|😄 smile laugh happy|😁 grin beam|😆 laugh squint|😅 sweat laugh relief|🤣 rofl rolling laugh|😂 joy tears laugh|🙂 slight smile|🙃 upside down|😉 wink|😊 blush smile|😇 halo angel innocent|🥰 love hearts|😍 heart eyes love|🤩 star struck wow|😘 kiss blow|😗 kiss|😚 kiss closed eyes|😙 kiss smile|😋 yum tasty|😛 tongue|😜 wink tongue crazy|🤪 zany crazy|😝 tongue squint|🤑 money|🤗 hug|🤭 oops hand mouth|🤫 shh quiet|🤔 think thinking hmm|🤐 zip mouth secret|🤨 raised eyebrow doubt|😐 neutral|😑 expressionless|😶 no mouth silent|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace awkward|😮‍💨 exhale relief|🤥 lie|😌 relieved calm|😔 pensive sad|😪 sleepy|🤤 drool|😴 sleep zzz|😷 mask sick|🤒 thermometer sick|🤕 bandage hurt|🤢 nauseated|🤮 vomit|🤧 sneeze|🥵 hot|🥶 cold freezing|🥴 woozy dizzy|😵 dizzy|🤯 mind blown exploding|🤠 cowboy|🥳 party celebrate|😎 cool sunglasses|🤓 nerd|🧐 monocle curious|😕 confused|😟 worried|🙁 frown|☹️ frown sad|😮 open mouth surprised|😯 hushed|😲 astonished shocked|😳 flushed embarrassed|🥺 pleading puppy eyes|😦 frown open mouth|😧 anguished|😨 fearful scared|😰 anxious sweat|😥 sad relieved|😢 cry tear|😭 sob crying|😱 scream fear|😖 confounded|😣 persevere|😞 disappointed|😓 downcast sweat|😩 weary|😫 tired|🥱 yawn bored|😤 triumph huff|😡 angry pout rage|😠 angry|🤬 swearing cursing|😈 devil smile|👿 imp angry devil|💀 skull dead|💩 poop|🤡 clown|👻 ghost|👽 alien|🤖 robot|😺 cat smile|😸 cat grin|😹 cat joy|😻 cat heart eyes|🙈 see no evil monkey|🙉 hear no evil|🙊 speak no evil",
  people:
    "👋 wave hello bye|🤚 raised back hand|✋ hand stop high five|🖖 vulcan|👌 ok perfect|🤌 pinched fingers|🤏 pinch small|✌️ peace victory|🤞 fingers crossed luck|🤟 love you|🤘 rock horns|🤙 call me|👈 point left|👉 point right|👆 point up|👇 point down|☝️ index up|👍 thumbs up like yes|👎 thumbs down dislike no|✊ fist|👊 punch fist bump|🤛 left fist|🤜 right fist|👏 clap applause|🙌 raise hands hooray|👐 open hands|🤲 palms up|🤝 handshake deal|🙏 pray thanks please|✍️ writing|💅 nail polish|💪 muscle strong flex|🧠 brain smart|👀 eyes look|👁️ eye|👅 tongue|👄 lips mouth|👶 baby|🧒 child|👦 boy|👧 girl|🧑 person|👨 man|👩 woman|🧓 older person|👴 old man|👵 old woman|🙋 raising hand|🙇 bow|🤦 facepalm|🤷 shrug|🙆 ok gesture|🙅 no gesture|💁 tipping hand|🧑‍💻 technologist coder developer|🧑‍💼 office worker|🧑‍🏫 teacher|🧑‍🎓 student graduate|🧑‍🔬 scientist|🧑‍🎨 artist|🧑‍🚀 astronaut|🦸 superhero|🏃 run running|🚶 walk|💃 dance|🕺 dance man|👯 party dancers|🧘 yoga meditate|👫 couple|👪 family",
  animals:
    "🐶 dog puppy|🐱 cat kitten|🐭 mouse|🐹 hamster|🐰 rabbit bunny|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐮 cow|🐷 pig|🐸 frog|🐵 monkey|🐔 chicken|🐧 penguin|🐦 bird|🐤 chick|🦆 duck|🦅 eagle|🦉 owl|🐺 wolf|🐴 horse|🦄 unicorn|🐝 bee honeybee|🐛 bug caterpillar|🦋 butterfly|🐌 snail|🐞 ladybug|🐢 turtle|🐍 snake|🦖 dinosaur t-rex|🐙 octopus|🦀 crab|🐠 fish tropical|🐬 dolphin|🐳 whale|🦈 shark|🐘 elephant|🦒 giraffe|🐪 camel|🐕 dog|🐈 cat|🌵 cactus|🎄 christmas tree|🌲 evergreen tree|🌳 tree|🌴 palm tree|🌱 seedling sprout|🌿 herb|🍀 clover luck|🍁 maple leaf|🍂 fallen leaves autumn|🌷 tulip|🌹 rose|🌻 sunflower|🌸 cherry blossom|💐 bouquet flowers|🌞 sun face|🌙 moon|⭐ star|🌟 glowing star|✨ sparkles|⚡ lightning zap|🔥 fire hot lit|🌈 rainbow|☀️ sun sunny|⛅ cloud sun|☁️ cloud|🌧️ rain|⛈️ storm|❄️ snowflake snow|☃️ snowman|🌊 wave ocean water|💧 droplet water",
  food: "🍏 green apple|🍎 apple|🍐 pear|🍊 orange|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🫐 blueberries|🍒 cherries|🍑 peach|🥭 mango|🍍 pineapple|🥥 coconut|🥝 kiwi|🍅 tomato|🥑 avocado|🍆 eggplant|🥕 carrot|🌽 corn|🌶️ chili hot pepper|🥒 cucumber|🥦 broccoli|🧄 garlic|🧅 onion|🥔 potato|🍞 bread|🥐 croissant|🥨 pretzel|🧀 cheese|🥚 egg|🍳 cooking egg|🥞 pancakes|🧇 waffle|🥓 bacon|🍗 chicken leg|🍔 burger hamburger|🍟 fries|🍕 pizza|🌭 hot dog|🥪 sandwich|🌮 taco|🌯 burrito|🥗 salad|🍝 spaghetti pasta|🍜 ramen noodles|🍲 stew pot|🍛 curry rice|🍣 sushi|🍱 bento|🥟 dumpling|🍤 shrimp|🍚 rice|🍙 rice ball|🍪 cookie|🎂 birthday cake|🍰 cake slice|🧁 cupcake|🍫 chocolate|🍬 candy|🍭 lollipop|🍩 donut doughnut|🍿 popcorn|🍦 ice cream|☕ coffee tea hot|🍵 tea|🧃 juice box|🥤 soda cup|🧋 bubble tea boba|🍺 beer|🍻 cheers beers|🥂 cheers champagne toast|🍷 wine|🥃 whisky|🍸 cocktail|🍾 champagne bottle celebrate|🥛 milk|🍽️ plate fork knife",
  activities:
    "⚽ soccer football|🏀 basketball|🏈 american football|⚾ baseball|🎾 tennis|🏐 volleyball|🏉 rugby|🎱 pool 8 ball|🏓 ping pong|🏸 badminton|🏏 cricket|🥅 goal|⛳ golf|🏹 archery|🎣 fishing|🥊 boxing|🥋 martial arts|⛸️ ice skate|🎿 ski|🏂 snowboard|🏋️ weight lifting gym|🚴 cycling bike|🏆 trophy winner|🥇 gold medal first|🥈 silver medal|🥉 bronze medal|🏅 medal|🎖️ military medal|🎗️ ribbon|🎫 ticket|🎟️ tickets|🎪 circus|🎭 theatre arts|🎨 art palette|🎬 movie film clapper|🎤 microphone sing karaoke|🎧 headphones music|🎼 music score|🎹 piano keyboard|🥁 drum|🎷 saxophone|🎺 trumpet|🎸 guitar|🎻 violin|🎲 dice game|♟️ chess|🎯 bullseye target goal|🎳 bowling|🎮 video game controller|🧩 puzzle|🎉 party popper tada celebrate|🎊 confetti|🎈 balloon|🎁 gift present|🎀 ribbon bow|🪅 pinata|🎆 fireworks|🎇 sparkler",
  travel:
    "🚗 car|🚕 taxi|🚌 bus|🚎 trolleybus|🏎️ race car|🚓 police car|🚑 ambulance|🚒 fire engine|🚚 truck delivery|🚜 tractor|🛵 scooter|🏍️ motorcycle|🚲 bicycle|🛴 kick scooter|🚨 siren alert|🚥 traffic light|🚧 construction|⛽ fuel|🚂 train locomotive|🚆 train|🚇 metro subway|✈️ airplane flight travel|🛫 departure|🛬 arrival|🚀 rocket launch ship|🛸 ufo|🚁 helicopter|⛵ sailboat|🚤 speedboat|🛳️ ship cruise|⚓ anchor|🗺️ map|🧭 compass|🏔️ mountain snow|⛰️ mountain|🌋 volcano|🏕️ camping|🏖️ beach|🏝️ island|🏜️ desert|🏟️ stadium|🏛️ classical building|🏗️ construction crane|🏠 house home|🏡 house garden|🏢 office building|🏥 hospital|🏦 bank|🏨 hotel|🏪 store shop|🏫 school|🏭 factory|🏰 castle|🗼 tower|🗽 statue of liberty|⛪ church|🕌 mosque|🛕 hindu temple|⛩️ shrine|🌍 globe earth world|🌏 globe asia|🌐 globe internet web|🏙️ city|🌃 night city|🌅 sunrise|🌄 sunrise mountains|🌉 bridge night",
  objects:
    "⌚ watch|📱 phone mobile|💻 laptop computer|⌨️ keyboard|🖥️ desktop computer|🖨️ printer|🖱️ mouse|💾 floppy save|💿 cd disc|📷 camera photo|📹 video camera|🎥 movie camera|📞 phone call|☎️ telephone|📺 tv television|📻 radio|🎙️ studio microphone podcast|⏰ alarm clock|⏳ hourglass time|⌛ hourglass done|📡 satellite antenna|🔋 battery|🔌 plug|💡 bulb idea light|🔦 flashlight|🕯️ candle|💸 money flying|💵 dollar money|💰 money bag|💳 credit card|🧾 receipt|💎 gem diamond|⚖️ scales balance|🔧 wrench tool|🔨 hammer|🛠️ tools|⚙️ gear settings|🔩 nut bolt|🧰 toolbox|🧲 magnet|🔬 microscope|🔭 telescope|💊 pill medicine|💉 syringe vaccine|🧪 test tube|🧬 dna|🔑 key|🗝️ old key|🔒 lock locked|🔓 unlocked|🚪 door|🛋️ couch|🛏️ bed|🧸 teddy bear|🖼️ picture frame|🛒 shopping cart|🎒 backpack|👓 glasses|👔 tie shirt|👕 t-shirt|👗 dress|👟 sneaker shoe|👑 crown king queen|💼 briefcase work|📦 package box|📫 mailbox|📮 postbox|✉️ envelope email|📧 email|📨 incoming envelope|📩 envelope arrow|📝 memo note write|📄 page document|📃 page curl|📑 bookmark tabs|📊 bar chart|📈 chart up increase|📉 chart down decrease|📋 clipboard|📅 calendar date|📆 tear-off calendar|🗓️ spiral calendar|📇 card index|🗂️ dividers|📁 folder|📂 open folder|🗃️ file box|📌 pushpin pin|📍 round pin location|📎 paperclip attach|🖇️ paperclips|📏 ruler|📐 triangle ruler|✂️ scissors|🖊️ pen|✏️ pencil|🖍️ crayon|📚 books|📖 open book|🔖 bookmark|🔗 link chain|📣 megaphone announce|📢 loudspeaker|🔔 bell notification|🔕 bell off mute|🔍 search magnify|🔎 search right",
  symbols:
    "❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid arrow heart|💝 heart ribbon gift|💯 hundred 100 perfect|💢 anger|💥 boom collision|💫 dizzy star|💦 sweat drops|💨 dash fast|💬 speech bubble chat|💭 thought bubble|🗯️ anger bubble|💤 zzz sleep|✅ check done yes|☑️ check box|✔️ check mark|❌ cross no wrong|❎ cross box|➕ plus add|➖ minus|➗ divide|✖️ multiply|❓ question|❔ white question|❗ exclamation|❕ white exclamation|‼️ double exclamation|⁉️ exclamation question|⚠️ warning|🚫 prohibited no|⛔ no entry|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle|🟥 red square|🟩 green square|🟦 blue square|🔺 red triangle up|🔻 red triangle down|🔸 orange diamond|🔹 blue diamond|♻️ recycle|🆗 ok button|🆕 new|🆓 free|🆙 up|🆒 cool|🔝 top|🔜 soon|🔛 on|▶️ play|⏸️ pause|⏹️ stop|⏺️ record|⏭️ next|⏮️ previous|🔁 repeat|🔀 shuffle|⬆️ up arrow|⬇️ down arrow|⬅️ left arrow|➡️ right arrow|↩️ back return|🔄 refresh|ℹ️ info|🔢 numbers|#️⃣ hash|🎵 music note|🎶 notes music|➰ loop|〰️ wavy|©️ copyright|®️ registered|™️ trademark|🏁 checkered flag finish|🚩 red flag|🏳️ white flag|🇮🇳 india flag",
};

export interface EmojiEntry {
  char: string;
  words: string;
  category: EmojiCategory;
}

export const EMOJIS: EmojiEntry[] = (Object.keys(RAW) as EmojiCategory[]).flatMap((category) =>
  RAW[category].split("|").map((entry) => {
    const space = entry.indexOf(" ");
    return { char: entry.slice(0, space), words: entry.slice(space + 1), category };
  }),
);

export const EMOJI_CATEGORIES = Object.keys(RAW) as EmojiCategory[];
