export interface KnowledgeArticle {
  title: string;
  category: string;
  summary: string;
  advice: string;
}

export const knowledgeBase: KnowledgeArticle[] = [
  {
    title: "Check leaves before treating",
    category: "Scouting",
    summary: "Look at both sides of several leaves and compare affected plants with nearby healthy ones.",
    advice: "Record the crop, growth stage, field location, and how many plants show symptoms. Recheck a marked sample in 2–3 days. A camera image alone is not a confirmed diagnosis."
  },
  {
    title: "Recognise possible water stress",
    category: "Crop health",
    summary: "Wilting, leaf rolling, and dry soil can be signs of water stress, but may have other causes.",
    advice: "Check soil moisture at root depth and inspect more than one area. Consider recent rainfall, drainage, and irrigation coverage before changing watering."
  },
  {
    title: "Scout for early pest signs",
    category: "Pest monitoring",
    summary: "Chewed edges, holes, frass, eggs, and clusters of insects can help guide a closer inspection.",
    advice: "Inspect several plants across the field and note the affected area. Identify the pest locally before choosing a control method; follow local guidance and product labels."
  },
  {
    title: "Document suspected leaf disease",
    category: "Disease monitoring",
    summary: "Spots, powdery growth, and yellowing are symptoms, not proof of a particular disease.",
    advice: "Capture clear images in good light, include the whole plant and a close-up, and record weather and spread. Seek local agronomy advice before treatment."
  }
];
