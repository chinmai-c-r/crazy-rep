import type { Diet } from "./types";

/**
 * Which diet a dish suits, worked out from its name and ingredient names (analysis_cache has no diet column).
 * It errs towards the stricter answer: a dish that might contain meat is "non_vegetarian", one that might contain
 * ghee or dairy is "vegetarian", never "vegan". So a vegetarian never gets a meat dish, and "vegan" means "no sign of
 * animal products or of the dishes that usually have them", not a guarantee.
 */

/** Meat, fish and seafood, in English and the Indian names that show up in dish titles. */
const MEAT =
  /\b(chicken|murgh|murg|kozhi|kodi|kori|mutton|lamb|goat|gosht|mamsam|beef|pork|bacon|ham|sausage|salami|meat|keema|kheema|kima|liver|kaleji|bheja|brain|paya|paaya|nalli|nihari|haleem|fish|meen|macher|maach|machhi|machli|mach|chepa|prawn|prawns|shrimp|jhinga|chingri|konju|era|eral|royyalu|kolambi|crab|nandu|lobster|squid|calamari|oyster|seafood|pomfret|surmai|seer|rohu|rahu|catla|katla|hilsa|ilish|bhetki|bombil|bombay duck|mackerel|bangda|sardine|mathi|tuna|salmon|anchovy|tilapia|basa|vanjaram|kingfish|rawas|sura|karimeen|kuzhambu meen|[a-z]*meen|sungta|sungat|kolim|tisrya|kalwa|mussels?|clams?|turkey|duck|quail|romali|shrimps|herring|catfish|ribs|tawook|dajaj|ayam|machali|machhali|maas|masor|macchi|machor|paplet|hooman|mori|moryechi|mamsaam|mamsa|rogan josh|non veg|non vegetarian|jhinga|crabs|prawns?)\b/;

/** Dishes that are usually made with meat unless the name says otherwise. */
const MEATY_DISH = /\b(biryani|biriyani|kebab|kabab|kebap|seekh|tikka|tandoori|korma|kofta|shawarma|cutlet|nuggets|manchurian|65|lollipop)\b/;

/** Signs the dish is vegetarian: if present, an ambiguous word like "tikka" or "biryani" is read as vegetarian. */
const VEG_SIGN =
  /\b(veg|vegetable|vegetables|veggie|paneer|aloo|potato|gobi|cauliflower|palak|spinach|mushroom|soya|soy|tofu|dal|dhal|daal|chana|chole|rajma|lobia|moong|sprouts?|corn|peas|matar|capsicum|methi|jackfruit|raw banana|kathal|baby corn|hara bhara|bhindi|okra|brinjal|baingan|vazhakkai|cabbage|beans|lentil|chickpea|bean|tomato|onion|paneer|cheese|egg ?less|mixed veg)\b/;

const EGG = /\b(eggs?(?!plant|less)|anda|omelette|omelet|eda|dimer|mutta|muttai|mayo|mayonnaise|quiche|frittata)\b|\begg(?:s)?\b/;

/** Dairy and honey: fine for vegetarians, not vegan. */
const DAIRY =
  /\b(milk|curd|dahi|yogurt|yoghurt|paneer|ghee|butter(?! beans?)|makhani|makhan|cheese|cream|creamy|malai|lassi|raita|chaas|chaash|buttermilk|kadhi|kheer|payasam|payasa|khoa|khova|mawa|rabri|rabdi|kulfi|ice cream|rasmalai|rasgulla|gulab jamun|peda|barfi|burfi|halwa|ladoo|laddu|jalebi|whey|honey|custard|tadka|dal fry|dal makhani|korma|naan|paratha|parotta|kulcha|bhatura|pulao|pulav|biryani|sheera|shrikhand|basundi|mishti|sandesh|rasgulla)\b/;

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ");

/** The strictest diet this dish suits. `ingredients` are the item names from its analysis, when it has any. */
export function dietOfDish(name: string, ingredients: string[] = []): Diet {
  const text = words([name, ...ingredients].join(" "));
  if (MEAT.test(text)) return "non_vegetarian";
  if (MEATY_DISH.test(text) && !VEG_SIGN.test(text) && !EGG.test(text)) return "non_vegetarian";
  if (EGG.test(text)) return "eggetarian";
  if (DAIRY.test(text)) return "vegetarian";
  return "vegan";
}
