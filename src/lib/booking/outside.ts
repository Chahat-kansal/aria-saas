/** Which tables stand outdoors, read from the area names shops already use. One list: the till's floor drawing and the rain plan both ask here. */
export const OUTSIDE = /patio|out ?door|outside|terrace|courtyard|garden|footpath|deck|balcony|alfresco|veranda/i
export const isOutdoors = (t: { seating_area?: string | null; section?: string | null; zone?: string | null }) => OUTSIDE.test(`${t.seating_area ?? ''} ${t.section ?? ''} ${t.zone ?? ''}`)
