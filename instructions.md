When scraping my site Datacentermap.com you need to do the following. 

Start at the starting point in links.json 

That will render a table with all the countries, go to the US which is 

```
<tr class=""><td class=""><a href="/usa/">USA</a></td><td class="right aligned">3881</td></tr>
```

This is an exmaple of one country which then renders a similar page with another table, where you will want to click a state like 

```
<tr class=""><td class=""><a href="/usa/texas/">Texas</a></td><td class="right aligned">390</td></tr>
```

After this you will want to click a city (or get the links through the process): 

```
<tr class=""><td class=""><a href="/usa/texas/dallas/">Dallas</a></td><td class="right aligned">173</td></tr>
```

For which then there will be property cards like 

```
<a class="ui card" href="/usa/texas/dallas/2323-bryan-street/" style="margin-bottom: 5px;"><div class="content"><div class="ui blue right corner label"><i aria-hidden="true" class="star outline icon"></i></div><div class="header" style="font-size: 15px;">2323 Bryan Street (DFW10)</div><div class="description">Digital Realty<br>2323 Bryan Street<br>75201 Dallas<img alt="Digital Realty" class="ui tiny right floated image" src="https://static.datacentermap.com/company/digital-realty-trust/logo.png"></div></div></a>
```

We want to get all the properties which will like likely need to scroll the list which is 

```
class="computer only left floated column mapsidebar"
```

We should be using Pupepteer and Cherio for this profile, then once a property link is obtained we need to save them into JSON 

USA-TEXAS.json in outputs directory with object 

{ state, city, location details, then profile details }