// A starter set so the timeline has something to explore.
// [type, title, start, end, region, theme, description]
// Regions are continents, as that is what Wikidata search fills in.
const EU = 'Europe', EA = 'Asia', SA = 'Asia', AM = 'Americas';
const POL = 'Politics and war', ART = 'Arts and ideas', SCI = 'Science and technology', EXP = 'Exploration';

export const SAMPLE = [
  ['epoch', 'Renaissance', 'c. 1350', 'c. 1600', EU, ART, 'Renewed interest in classical learning and art, spreading from Italy across Europe.'],
  ['epoch', 'Age of Enlightenment', 'c. 1685', 'c. 1815', EU, ART, 'Reason and empirical science as the basis for knowledge and government.'],
  ['epoch', 'Industrial Revolution', 'c. 1760', 'c. 1840', EU, SCI, 'The shift to machine manufacturing, beginning in Britain.'],
  ['epoch', 'Ming dynasty', '1368', '1644', EA, POL, 'Ruled China between the Mongol Yuan and the Manchu Qing.'],
  ['epoch', 'Qing dynasty', '1644', '1912', EA, POL, 'The last imperial dynasty of China.'],
  ['epoch', 'Edo period', '1603', '1868', EA, POL, 'Japan under the Tokugawa shogunate.'],
  ['epoch', 'Mughal Empire', '1526', '1857', SA, POL, 'Ruled much of the Indian subcontinent at its height.'],
  ['epoch', 'Inca Empire', '1438', '1533', AM, POL, ''],

  ['event', 'Hundred Years’ War', '1337', '1453', EU, POL, 'A series of wars between England and France.'],
  ['event', 'Black Death in Europe', '1346', '1353', EU, '', ''],
  ['event', 'Zheng He’s voyages', '1405', '1433', EA, EXP, 'Seven Ming expeditions across the Indian Ocean.'],
  ['event', 'Painting of the Sistine Chapel ceiling', '1508', '1512', EU, ART, 'By Michelangelo, for Pope Julius II.'],
  ['event', 'Japanese invasions of Korea', '1592', '1598', EA, POL, 'Also known as the Imjin War.'],
  ['event', 'Thirty Years’ War', '23 May 1618', '24 October 1648', EU, POL, 'From the Defenestration of Prague to the Peace of Westphalia.'],
  ['event', 'Building of the Taj Mahal', 'c. 1632', 'c. 1653', SA, ART, 'Commissioned by Shah Jahan as a tomb for Mumtaz Mahal.'],
  ['event', 'Great Northern War', '1700', '1721', EU, POL, 'Ended Sweden’s time as a great power and began Russia’s.'],
  ['event', 'Seven Years’ War', '1756', '1763', EU, POL, ''],
  ['event', 'American Revolutionary War', '19 April 1775', '3 September 1783', AM, POL, 'From Lexington and Concord to the Treaty of Paris.'],
  ['event', 'French Revolution', '5 May 1789', '9 November 1799', EU, POL, 'From the opening of the Estates General to Napoleon’s coup.'],
  ['event', 'Haitian Revolution', 'August 1791', '1 January 1804', AM, POL, 'Ended with Haiti’s declaration of independence.'],
  ['event', 'Napoleonic Wars', '18 May 1803', '20 November 1815', EU, POL, ''],

  ['person', 'Leonardo da Vinci', '15 April 1452', '2 May 1519', EU, ART, ''],
  ['person', 'Akbar', '15 October 1542', '27 October 1605', SA, POL, 'Third Mughal emperor.'],
  ['person', 'Tokugawa Ieyasu', '31 January 1543', '1 June 1616', EA, POL, 'Founder of the Tokugawa shogunate.'],
  ['person', 'Galileo Galilei', '15 February 1564', '8 January 1642', EU, SCI, ''],
  ['person', 'William Shakespeare', 'April 1564', '23 April 1616', EU, ART, 'Baptised on 26 April; the exact birth date is not recorded.'],
  ['person', 'Isaac Newton', '25 December 1642', '20 March 1727', EU, SCI, 'Dates as written in England at the time, in the Julian calendar.'],
  ['person', 'Kangxi Emperor', '4 May 1654', '20 December 1722', EA, POL, ''],
  ['person', 'Benjamin Franklin', '17 January 1706', '17 April 1790', AM, POL, ''],
  ['person', 'Wolfgang Amadeus Mozart', '27 January 1756', '5 December 1791', EU, ART, ''],

  ['event', 'Fall of Constantinople', '29 May 1453', null, EU, POL, 'The Ottomans take the city, ending the Byzantine Empire.'],
  ['event', 'Gutenberg Bible printed', 'c. 1455', null, EU, SCI, ''],
  ['event', 'Columbus reaches the Americas', '12 October 1492', null, AM, EXP, ''],
  ['event', 'Luther’s Ninety-five Theses', '31 October 1517', null, EU, ART, ''],
  ['event', 'Galileo observes Jupiter’s moons', '7 January 1610', null, EU, SCI, ''],
  ['event', 'Newton publishes the Principia', '5 July 1687', null, EU, SCI, ''],
  ['event', 'US Declaration of Independence', '4 July 1776', null, AM, POL, ''],
  ['event', 'Storming of the Bastille', '14 July 1789', null, EU, POL, ''],
  ['event', 'Battle of Waterloo', '18 June 1815', null, EU, POL, ''],
  ['event', 'Perry’s ships arrive in Japan', '8 July 1853', null, EA, POL, ''],
  ['event', 'Darwin publishes On the Origin of Species', '24 November 1859', null, EU, SCI, ''],
];
